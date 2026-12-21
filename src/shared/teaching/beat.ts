// The live teacher, one beat at a time (20–40 s of speech + board).
//   chooseMove      — PURE decision: what is the next teaching move? (re-teach at >= 30% missed, insert a prerequisite, fair cold-calls, praise)
//   nextBeatPrompt  — the fast-model prompt that writes the beat for that move
//   parseBeat       — tolerant reader (repairs JSON, clamps word pins, drops ops that cannot resolve) → Beat
//   validateBeat    — the gate every beat passes before a child sees it (length, op targets, figure specs, safety, placeholders, idioms)
//   templateBeat    — the safe beat used when the model fails or the beat does not validate
// Pure TypeScript — no network, no DOM: runs in the browser, in tests and in Deno.
import {
  BEAT_WORDS_MAX, BEAT_WORDS_MIN, type Beat, type BeatSeed, type Blueprint, type BoardOp, type CheckResult, type ClassSnapshot, type Colour, type FigureKind, type Lang, type Misconception,
  type Move, type NextBeatRequest, type PinnedOp, type StudentSnapshot, type TeacherPersona, type Tone,
} from './types.ts';
import { BoardCommandSchema, words, type Question } from '../types.ts';
import { tokenize } from '../tutor/answer.ts';
import {
  americanIn, asArr, clean, hasReviewerFlag, isObj, leftoverPlaceholders, questionProblems, readJsonObject, readQuestion, REVIEWER_FLAG, TeachParseError, unsafeText, usesMathSingular, wordCount,
} from './json.ts';
import { TEACHER_STYLE } from './blueprint.ts';

// ───────────────────────── tunables ─────────────────────────
export const RETEACH_MISS_RATE = 0.3;      // >= 30% missed a check → re-teach
export const COLD_CALL_GAP = 10;           // never the same child twice within this many beats
export const MAX_REMEDIAL_IN_ROW = 2;      // then move on (and the facilitator is told)
export const MAX_OPS = 8;                  // ops per beat (the board holds ~9 things a page)

// ───────────────────────── small helpers ─────────────────────────
const norm = (s: string) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** Does a skill label (id or name) match another one? */
export function sameSkill(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false; const x = norm(a), y = norm(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
export function masteryOf(s: StudentSnapshot, skill?: string | null): number | null {
  if (!skill) return null;
  let best: number | null = null;
  for (const [k, v] of Object.entries(s.mastery ?? {})) if (sameSkill(k, skill) && Number.isFinite(v)) best = best === null ? v : Math.min(best, v);
  return best;
}
const overlap = (a: string, b: string): number => { const A = new Set(tokenize(a)); const B = new Set(tokenize(b)); if (!A.size || !B.size) return 0; let n = 0; for (const t of A) if (B.has(t)) n++; return n; };
const LEVEL_RANK = { support: 0, core: 1, stretch: 2 } as const;
const askedKey = (s: StudentSnapshot) => (s.lastAskedAt ? Date.parse(s.lastAskedAt) || 0 : 0);   // never asked → 0 → first

// ───────────────────────── chooseMove ─────────────────────────
export interface ChooseMoveInput {
  blueprint: Blueprint; seedIndex: number;
  history?: { move: Move; id: string; narration: string }[];
  lastCheck?: CheckResult | null; lostCount?: number;
  students: StudentSnapshot[];
  wantCallOn?: boolean; recentCallOns?: string[]; volunteers?: string[];
}
export interface MoveDecision {
  move: Move; seedIndex: number; seed: BeatSeed | null;
  /** New seedIndex = seedIndex + seedAdvance (1 normal, 0 remedial). */
  seedAdvance: number;
  reason: string;
  missRate?: number; reteachSkill?: string;
  misconception?: Misconception; analogy?: string; prerequisite?: { skill: string; name: string };
  callOn?: NonNullable<Beat['callOn']>;
  /** A child who got the last check right and deserves a short, specific, first-name praise. */
  praise?: string;
  slowDown?: boolean;
  /** Told to the facilitator when the class is still stuck after two remedial beats. */
  stuck?: boolean;
}

function checkQuestionOf(bp: Blueprint, c?: CheckResult | null): Question | undefined { return c ? bp.checks?.[c.questionId] : undefined; }

function optionText(q: Question | undefined, key: string): string {
  const opts = q?.options ?? []; const k = clean(key);
  if (opts.includes(k)) return k;
  const hit = opts.find((o) => o.toLowerCase() === k.toLowerCase()); if (hit) return hit;
  const letter = /^\(?([A-Da-d])[).]?$/.exec(k); if (letter && opts[letter[1].toUpperCase().charCodeAt(0) - 65]) return opts[letter[1].toUpperCase().charCodeAt(0) - 65];
  if (/^\d+$/.test(k) && opts[Number(k)] !== undefined) return opts[Number(k)];
  return k;
}
/** The blueprint misconception most likely behind the wrong answers (uses the most-chosen wrong option; null when nothing fits). */
export function likelyMisconception(bp: Blueprint, check: CheckResult | null | undefined): Misconception | null {
  const list = (bp.misconceptions ?? []).filter((m) => m.wrong);
  if (!list.length || !check) return null;
  const q = checkQuestionOf(bp, check);
  const wrong = Object.entries(check.wrongByOption ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const evidence = wrong.length ? optionText(q, wrong[0][0]) : '';
  const probes = [evidence ? `${evidence} ${q?.text ?? ''}` : '', q?.explain ?? '', q?.text ?? ''].filter(Boolean);
  let best: Misconception | null = null; let bestScore = 0;
  for (const m of list) {
    const target = `${m.wrong} ${m.why}`;
    let score = 0;
    probes.forEach((p, i) => { score += overlap(p, target) * (i === 0 && evidence ? 3 : 1); });
    if (evidence && overlap(evidence, m.wrong) > 0) score += 4;
    if (score > bestScore) { best = m; bestScore = score; }
  }
  return best;
}

function pickAnalogy(bp: Blueprint, history: { narration: string }[], streak: number): string | undefined {
  const list = (bp.analogies ?? []).filter(Boolean); if (!list.length) return undefined;
  const text = history.slice(-8).map((h) => h.narration).join(' ');
  const used = (a: string) => { const t = tokenize(a); return t.length ? overlap(a, text) / t.length >= 0.45 : false; };
  const unused = list.filter((a) => !used(a));
  return (unused.length ? unused : list)[streak % (unused.length || list.length)];
}

function calledRecently(input: ChooseMoveInput, students: StudentSnapshot[]): Set<string> {
  const out = new Set<string>((input.recentCallOns ?? []).slice(-COLD_CALL_GAP));
  const recent = (input.history ?? []).slice(-COLD_CALL_GAP).filter((h) => h.move === 'cold_call');
  for (const h of recent) for (const s of students) if (new RegExp(`\\b${s.first_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(h.narration)) out.add(s.student_id);
  return out;
}

/** Fair cold-call: present children only, never the same child twice within 10 beats, never asking a weak child something hard. */
export function pickCallOn(students: StudentSnapshot[], seed: BeatSeed | null, input: Pick<ChooseMoveInput, 'history' | 'recentCallOns' | 'volunteers'>): NonNullable<Beat['callOn']> | null {
  const recent = calledRecently(input as ChooseMoveInput, students);
  const eligible = students.filter((s) => s.present && s.first_name && !recent.has(s.student_id));
  if (!eligible.length) return null;
  const order = (a: StudentSnapshot, b: StudentSnapshot) => askedKey(a) - askedKey(b) || a.student_id.localeCompare(b.student_id);
  const mk = (s: StudentSnapshot, why: NonNullable<Beat['callOn']>['why']) => ({ student_id: s.student_id, first_name: s.first_name, why });
  const vols = new Set(input.volunteers ?? []);
  const volunteer = eligible.filter((s) => vols.has(s.student_id)).sort(order)[0];
  if (volunteer) return mk(volunteer, 'volunteer');
  const skill = seed?.skill;
  if (seed?.move === 'challenge') {
    const strong = eligible.filter((s) => s.level === 'stretch').sort(order)[0];
    if (strong) return mk(strong, 'stretch');
    const best = [...eligible].filter((s) => s.level !== 'support').sort((a, b) => (masteryOf(b, skill) ?? 0.5) - (masteryOf(a, skill) ?? 0.5) || order(a, b))[0];
    if (best) return mk(best, 'stretch');
    return mk([...eligible].sort(order)[0], 'confidence');
  }
  const shy = (s: StudentSnapshot) => (s.needs ?? []).some((n) => /shy|quiet|hesitan|nervous|low confidence/i.test(n));
  const lowMastery = (s: StudentSnapshot) => { const m = masteryOf(s, skill); return m !== null && m < 0.5; };
  const revisit = eligible.filter((s) => skill && (s.recentMistakes ?? []).some((m) => sameSkill(m.skill, skill))).sort(order)[0];
  const confidence = eligible.filter((s) => shy(s) || s.level === 'support' || lowMastery(s)).sort(order)[0];
  // alternate so the same kind of child is not always picked: revisit children get a turn when no confidence child is overdue
  if (confidence && (!revisit || askedKey(confidence) <= askedKey(revisit))) return mk(confidence, 'confidence');
  if (revisit) return mk(revisit, 'revisit');
  return mk([...eligible].sort(order)[0], 'confidence');
}

function missingPrerequisite(bp: Blueprint, check: CheckResult, students: StudentSnapshot[], skillGuess?: string): { skill: string; name: string } | null {
  const prereqs = bp.prerequisites ?? []; if (!prereqs.length) return null;
  const direct = prereqs.find((p) => sameSkill(p.skill, skillGuess) || sameSkill(p.name, skillGuess));
  if (direct) return direct;
  const missed = new Set(check.missedBy ?? []);
  const group = students.filter((s) => s.present && (missed.size ? missed.has(s.student_id) : true));
  if (!group.length || !missed.size) return null;
  for (const p of prereqs) {
    const low = group.filter((s) => { const m = masteryOf(s, p.skill) ?? masteryOf(s, p.name); return m !== null && m < 0.5; }).length;
    if (low / group.length >= RETEACH_MISS_RATE && low >= Math.min(2, group.length)) return p;
  }
  return null;
}

function pickPraise(input: ChooseMoveInput, students: StudentSnapshot[], check: CheckResult): string | undefined {
  const missed = new Set(check.missedBy ?? []);
  if (!check.missedBy && check.correct < check.total) return undefined;     // cannot tell who was right
  const recentText = (input.history ?? []).slice(-5).map((h) => h.narration).join(' ');
  const recentCalls = calledRecently(input, students);
  const ok = students.filter((s) => s.present && s.first_name && !missed.has(s.student_id) && !recentCalls.has(s.student_id) && !new RegExp(`\\b${s.first_name}\\b`, 'i').test(recentText));
  ok.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || askedKey(a) - askedKey(b) || a.student_id.localeCompare(b.student_id));   // encourage the children who need it most
  return ok[0]?.first_name;
}

/**
 * Decides the next teaching move. Pure: the same input always gives the same answer.
 *  1. >= 30% missed the last check → re-teach with a different analogy, naming the likely misconception; if the missing skill is a blueprint
 *     prerequisite, insert a 'prerequisite' beat instead. (At most 2 remedial beats in a row, then move on and tell the facilitator.)
 *  2. Many "I'm lost" taps → re-teach slowly.
 *  3. Otherwise the planned seed; an ask_class / challenge beat becomes a 'cold_call' to a fairly chosen present child when asked for.
 */
export function chooseMove(input: ChooseMoveInput): MoveDecision {
  const bp = input.blueprint; const seeds = bp.seeds ?? [];
  const history = input.history ?? [];
  const students = input.students ?? [];
  const present = students.filter((s) => s.present);
  const seed = seeds[input.seedIndex] ?? null;
  const base = { seedIndex: input.seedIndex, seed };
  if (!seed) return { ...base, move: 'exit', seedAdvance: 0, reason: 'The plan is finished.' };

  let streak = 0;
  for (let i = history.length - 1; i >= 0 && (history[i].move === 'reexplain' || history[i].move === 'prerequisite'); i--) streak++;

  const c = input.lastCheck;
  let missRate: number | undefined;
  if (c && c.total > 0) {
    const wrong = Math.max(0, c.total - c.correct);
    missRate = wrong / c.total;
    if (missRate >= RETEACH_MISS_RATE && wrong >= Math.min(2, c.total)) {
      if (streak >= MAX_REMEDIAL_IN_ROW) {
        return { ...base, move: seed.move, seedAdvance: 1, reason: `${Math.round(missRate * 100)}% still missed the check after ${streak} re-teaches; moving on and flagging it to the facilitator.`, missRate, stuck: true };
      }
      const q = checkQuestionOf(bp, c);
      const skill = c.skill ?? q?.skill ?? seeds[Math.max(0, input.seedIndex - 1)]?.skill;
      const pre = missingPrerequisite(bp, c, students, skill);
      const pct = `${Math.round(missRate * 100)}%`;
      if (pre) return { ...base, move: 'prerequisite', seedAdvance: 0, reason: `${pct} missed a check and the missing skill is the prerequisite "${pre.name}".`, missRate, reteachSkill: skill, prerequisite: pre, slowDown: true };
      const mis = likelyMisconception(bp, c) ?? undefined;
      return { ...base, move: 'reexplain', seedAdvance: 0, reason: `${pct} missed the check${mis ? `; likely mistake: ${mis.wrong}` : ''}.`, missRate, reteachSkill: skill, misconception: mis, analogy: pickAnalogy(bp, history, streak), slowDown: true };
    }
  }
  const lost = Math.max(0, Number(input.lostCount ?? 0));
  if (lost >= Math.max(3, Math.ceil(present.length * 0.25)) && streak < MAX_REMEDIAL_IN_ROW) {
    return { ...base, move: 'reexplain', seedAdvance: 0, reason: `${lost} children tapped "I'm lost".`, analogy: pickAnalogy(bp, history, streak), slowDown: true };
  }

  let decision: MoveDecision = { ...base, move: seed.move, seedAdvance: 1, reason: `Planned beat ${seed.id}.`, ...(missRate !== undefined ? { missRate } : {}) };
  if (c && missRate !== undefined && missRate < RETEACH_MISS_RATE) { const praise = pickPraise(input, students, c); if (praise) decision = { ...decision, praise, reason: `${decision.reason} The class did well on the last check.` }; }
  if (input.wantCallOn && (seed.move === 'ask_class' || seed.move === 'challenge')) {
    const callOn = pickCallOn(students, seed, input);
    if (callOn) decision = { ...decision, move: 'cold_call', callOn, reason: `${decision.reason} Asking ${callOn.first_name} (${callOn.why}).` };
  }
  return decision;
}

// ───────────────────────── board ops: reading + checking ─────────────────────────
const COLOURS = new Set(['ink', 'blue', 'red', 'green', 'orange', 'purple', 'grey']);
const TONES = new Set(['key', 'warn', 'tip']);
const LINE_ROLES = new Set(['rule', 'step', 'note', 'label']);
export const FIGURE_KINDS: readonly FigureKind[] = ['diagram', 'shape', 'graph', 'geometry', 'numberline', 'table', 'venn', 'timeline', 'sim', 'image', 'bars'];
const FIG_TYPE: Record<string, string> = { diagram: 'diagram.insert', shape: 'shape.draw', graph: 'graph.plot', geometry: 'geometry.construct', numberline: 'numberline', table: 'table.draw', venn: 'venn', timeline: 'timeline', sim: 'sim.start', image: 'image.insert' };
/** Built-in diagrams and their label names (docs/classroom-ai/BOARD_COMMANDS.md). */
export const DIAGRAMS: Record<string, string[]> = {
  plant_cell: ['Cell wall', 'Cell membrane', 'Mitochondrion', 'Chloroplast', 'Nucleus', 'Vacuole', 'Cytoplasm'],
  animal_cell: ['Cell membrane', 'Cytoplasm', 'Mitochondrion', 'Vacuole', 'Nucleus'],
  heart: ['Vena cava', 'Pulmonary artery', 'Aorta', 'Pulmonary vein', 'Right atrium', 'Right ventricle', 'Left atrium', 'Left ventricle'],
  photosynthesis: ['Sunlight', 'Carbon dioxide', 'Oxygen', 'Water', 'Glucose', 'Chlorophyll'],
  digestive_system: ['Mouth', 'Oesophagus', 'Liver', 'Stomach', 'Small intestine', 'Large intestine', 'Anus'],
  food_chain: ['Sun', 'Grass', 'Producer', 'Grasshopper', 'Primary consumer', 'Frog', 'Secondary consumer', 'Snake', 'Tertiary consumer', 'Hawk', 'Top consumer'],
  simple_circuit: ['Cell', 'Switch', 'Current', 'Bulb', 'Wire'],
  water_cycle: ['Evaporation', 'Condensation', 'Cloud', 'Precipitation', 'Runoff', 'Sea'],
  atom: ['Nucleus', 'Shell', 'Proton', 'Neutron', 'Electron'],
  triangle_types: ['Equilateral', 'Isosceles', 'Scalene', 'Acute', 'Right', 'Obtuse'],
  fraction_bar: [],
  india_map_outline: ['New Delhi', 'Mumbai', 'Hyderabad', 'Kolkata', 'Chennai', 'Arabian Sea', 'Bay of Bengal', 'Indian Ocean'],
  sentence_diagram: ['Subject', 'Verb', 'Object', 'Article', 'Adjective', 'Adverb'],
};
const BUILTIN_IMAGES = new Set(['leaf', 'ship', 'bulb']);
const EXPR_OK = /^[0-9a-zA-Z_+\-*/^().,\s]+$/;

/** Problems with a figure spec (empty = the board can draw it). */
export function figureProblems(kind: string, specIn: unknown): string[] {
  if (!(FIGURE_KINDS as readonly string[]).includes(kind)) return [`unknown figure kind "${kind}"`];
  if (!isObj(specIn)) return ['the figure spec must be an object'];
  const spec: Record<string, any> = { ...specIn }; delete spec.type; delete spec.at; delete spec.size; delete spec.id;
  if (kind === 'bars') {
    const v = asArr(spec.values);
    if (v.length < 2 || v.length > 8 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return ['bars need "values": 2 to 8 numbers (0 or more)'];
    if (spec.labels !== undefined && (!Array.isArray(spec.labels) || spec.labels.length !== v.length)) return ['bars "labels" must match "values" one for one'];
    return [];
  }
  const out: string[] = [];
  if (kind === 'diagram') {
    const id = String(spec.libraryId ?? '');
    if (!DIAGRAMS[id]) return [`unknown diagram "${id}" (use one of ${Object.keys(DIAGRAMS).join(', ')})`];
    const known = DIAGRAMS[id].map((l) => l.toLowerCase());
    const bad = asArr(spec.labels).filter((l) => !known.includes(String(l).toLowerCase()));
    if (bad.length) out.push(`diagram "${id}" has no label ${bad.map(String).join(', ')}`);
  }
  if (kind === 'image' && !BUILTIN_IMAGES.has(String(spec.assetId ?? ''))) return [`image "${spec.assetId}" is not built in (use leaf, ship or bulb)`];
  if (kind === 'graph') for (const f of asArr(spec.fns)) if (!isObj(f) || typeof f.expr !== 'string' || !EXPR_OK.test(f.expr)) out.push('a graph formula uses unsupported characters');
  const parsed = BoardCommandSchema.safeParse({ ...spec, type: FIG_TYPE[kind], at: [0, 0], ...(kind === 'shape' || kind === 'diagram' ? {} : {}) });
  if (!parsed.success) out.push(parsed.error.issues.slice(0, 2).map((i) => `${i.path.join('.') || 'spec'}: ${i.message}`).join('; '));
  if (kind === 'shape') {
    const pts = asArr(spec.points);
    if (!pts.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) <= 1600))) out.push('shape points must be [x, y] pairs inside the board');
  }
  if (kind === 'table' && !asArr(spec.rows).every((r) => Array.isArray(r))) out.push('table rows must be lists');
  return out;
}

const targetOps = new Set(['point', 'highlight', 'circle', 'underline', 'erase']);
const colourOf = (v: unknown): Colour | undefined => (typeof v === 'string' && COLOURS.has(v) ? (v as Colour) : undefined);
const MAX_LEN: Record<string, number> = { title: 80, line: 110, callout: 130, parking: 160 };

/** Reads one op; null when it cannot be repaired (the reason goes to `why`). */
export function readOp(raw: unknown, why?: string[]): BoardOp | null {
  if (!isObj(raw)) { why?.push('an op is not an object'); return null; }
  const op = clean(raw.op ?? raw.type).toLowerCase();
  const id = clean(raw.id) || undefined; const withId = (o: Record<string, unknown>): BoardOp => (id ? { ...o, id } : o) as unknown as BoardOp;
  const text = (k = 'text') => clean(raw[k]);
  switch (op) {
    case 'title': case 'line': case 'callout': case 'parking': {
      const t = text(); if (!t) { why?.push(`${op}: no text`); return null; }
      if (t.length > (MAX_LEN[op] ?? 120)) { why?.push(`${op}: text longer than ${MAX_LEN[op]} characters`); return null; }
      if (op === 'title') return withId({ op: 'title', text: t });
      if (op === 'parking') return { op: 'parking', text: t };
      if (op === 'line') { const o: BoardOp = withId({ op: 'line', text: t, role: (LINE_ROLES.has(raw.role) ? raw.role : 'step') as 'step' }); const c = colourOf(raw.colour); return c ? { ...o, colour: c } as BoardOp : o; }
      return withId({ op: 'callout', text: t, tone: (TONES.has(raw.tone) ? raw.tone : 'key') as Tone });
    }
    case 'math': {
      const latex = clean(raw.latex); const steps = asArr(raw.steps).filter(isObj).map((s) => ({ latex: clean(s.latex), ...(clean(s.reason) ? { reason: clean(s.reason) } : {}) })).filter((s) => s.latex);
      if (!latex && !steps.length) { why?.push('math: no latex'); return null; }
      if ([latex, ...steps.map((s) => s.latex)].some((l) => l.length > 220)) { why?.push('math: a line is too long'); return null; }
      const c = colourOf(raw.colour);
      return withId({ op: 'math', ...(steps.length ? { steps } : { latex }), ...(c ? { colour: c } : {}) } as BoardOp);
    }
    case 'figure': {
      const kind = clean(raw.kind).toLowerCase().replace(/[^a-z]/g, '');
      const spec = isObj(raw.spec) ? { ...raw.spec } : null;
      if (!spec) { why?.push('figure: no spec'); return null; }
      const fixedKind = (FIGURE_KINDS as readonly string[]).includes(kind) ? kind : '';
      const pr = figureProblems(fixedKind || kind, spec); if (pr.length) { why?.push(`figure ${kind}: ${pr[0]}`); return null; }
      delete spec.type; delete spec.at; delete spec.size; delete spec.id;
      return withId({ op: 'figure', kind: fixedKind as FigureKind, spec, ...(clean(raw.caption) ? { caption: clean(raw.caption) } : {}) });
    }
    case 'point': case 'highlight': case 'circle': case 'underline': case 'erase': {
      const target = clean(raw.target); if (!target) { why?.push(`${op}: no target`); return null; }
      const c = colourOf(raw.colour);
      return op === 'point' ? { op: 'point', target } : ({ op, target, ...(c ? { colour: c } : {}) } as BoardOp);
    }
    case 'page': return { op: 'page', ...(clean(raw.title) ? { title: clean(raw.title) } : {}) };
    case 'split': return { op: 'split', ...(clean(raw.left) ? { left: clean(raw.left) } : {}), ...(clean(raw.right) ? { right: clean(raw.right) } : {}) };
    case 'recap': { const points = asArr(raw.points).map(clean).filter(Boolean).slice(0, 6); if (!points.length) { why?.push('recap: no points'); return null; } return { op: 'recap', points }; }
    case 'raw': why?.push('raw ops (with coordinates) are not allowed in live beats'); return null;
    default: why?.push(`unknown op "${op || '?'}"`); return null;
  }
}
const opTexts = (o: BoardOp): string[] => {
  switch (o.op) {
    case 'title': case 'line': case 'callout': case 'parking': return [o.text];
    case 'math': return [o.latex ?? '', ...(o.steps ?? []).flatMap((s) => [s.latex, s.reason ?? ''])];
    case 'figure': return [o.caption ?? '', ...JSON.stringify(o.spec ?? {}).match(/"((?:[^"\\]|\\.)*)"/g)?.map((s) => s.slice(1, -1)) ?? []];
    case 'page': return [o.title ?? ''];
    case 'split': return [o.left ?? '', o.right ?? ''];
    case 'recap': return o.points;
    default: return [];
  }
};

// ───────────────────────── Beat: read + validate ─────────────────────────
export interface BeatContext {
  id: string; move: Move; grade?: number; seed?: BeatSeed | null; blueprint?: Blueprint | null;
  /** Ids already on the board (earlier beats). Pointer ops may target them. */
  knownIds?: string[]; lang?: Lang; callOn?: Beat['callOn']; sources?: Beat['sources'];
}
const THINK: Partial<Record<Move, number>> = { ask_class: 8, challenge: 12, cold_call: 6, exit: 10, pair_task: 30, prior: 8 };
const MODEL_QUESTION_MOVES = new Set<Move>(['reexplain', 'prerequisite', 'cold_call', 'prior']);

/** Reads a model reply into a Beat. Ops that cannot be repaired or whose target does not exist are dropped (listed in `dropped`). */
export function parseBeatDetailed(text: string, ctx: BeatContext): { beat: Beat; dropped: string[] } {
  const d = readJsonObject(text, 'a beat');
  const root = isObj(d.beat) ? d.beat : d;
  const narration = clean(root.narration ?? root.say ?? root.text);
  if (!narration) throw new TeachParseError('The beat has no narration.');
  const n = wordCount(narration);
  const dropped: string[] = [];
  const pinned: { at: number; op: BoardOp; i: number }[] = [];
  asArr(root.ops ?? root.board).forEach((item, i) => {
    if (!isObj(item)) { dropped.push('an op is not an object'); return; }
    const flat = typeof item.op === 'string';
    const rawOp = flat ? item : item.op;
    const why: string[] = []; const op = readOp(rawOp, why);
    if (!op) { dropped.push(why[0] ?? 'bad op'); return; }
    const atRaw = Number(item.at ?? (isObj(rawOp) ? (rawOp as any).at : 0));
    const at = Number.isFinite(atRaw) ? Math.max(0, Math.min(n, Math.round(atRaw))) : 0;
    pinned.push({ at, op, i });
  });
  pinned.sort((a, b) => a.at - b.at || a.i - b.i);
  const known = new Set(ctx.knownIds ?? []);
  const ops: PinnedOp[] = [];
  for (const p of pinned) {
    if ('target' in p.op && targetOps.has(p.op.op)) {
      if (!known.has(p.op.target)) { dropped.push(`${p.op.op}: "${p.op.target}" is not on the board`); continue; }
    }
    const id = (p.op as { id?: string }).id; if (id) known.add(id);
    ops.push({ at: p.at, op: p.op });
  }
  const trimmed = ops.slice(0, MAX_OPS + 2);

  const beat: Beat = { id: ctx.id, move: ctx.move, narration, ops: trimmed };
  const tr: Beat['translations'] = {};
  if (isObj(root.translations)) { if (clean(root.translations.hi)) tr.hi = clean(root.translations.hi); if (clean(root.translations.te)) tr.te = clean(root.translations.te); }
  if (tr.hi || tr.te) beat.translations = tr;
  // the question: a blueprint check for the planned beats, a model-made one only for remedial / oral beats
  const seedQ = ctx.seed?.checkId ? ctx.blueprint?.checks?.[ctx.seed.checkId] : undefined;
  if (seedQ && ctx.move !== 'reexplain' && ctx.move !== 'prerequisite') beat.question = seedQ;
  else if (MODEL_QUESTION_MOVES.has(ctx.move) && root.question) {
    const q = readQuestion(root.question, `${ctx.id}-q`);
    if (q && !questionProblems(q, 'q').length) beat.question = q; else if (root.question) dropped.push('the model\'s question was not usable');
  }
  if (ctx.callOn) beat.callOn = ctx.callOn;
  const think = Number(root.thinkSec ?? root.think_sec); beat.thinkSec = Number.isFinite(think) && think >= 0 ? Math.min(60, Math.round(think)) : THINK[ctx.move];
  if (beat.thinkSec === undefined) delete beat.thinkSec;
  if (ctx.seed?.skill) beat.skill = ctx.seed.skill;
  const src = ctx.sources ?? ctx.seed?.sources; if (src?.length) beat.sources = src;
  if (clean(root.note)) beat.note = clean(root.note).slice(0, 200);
  return { beat, dropped };
}
export function parseBeat(text: string, ctx: BeatContext): Beat { return parseBeatDetailed(text, ctx).beat; }

export interface BeatChecks { ok: boolean; errors: string[]; warnings: string[]; words: number }
export interface ValidateBeatOptions { grade?: number; knownIds?: string[] }

/** The gate every beat passes: narration 25–110 words, every op valid and pinned inside the narration, targets that exist, nothing unsafe, no placeholders, no American idioms. */
export function validateBeat(beat: Beat, opts: ValidateBeatOptions = {}): BeatChecks {
  const errors: string[] = []; const warnings: string[] = [];
  if (!isObj(beat) || typeof beat.narration !== 'string') return { ok: false, errors: ['The beat has no narration.'], warnings, words: 0 };
  const n = words(beat.narration).length;
  if (n < BEAT_WORDS_MIN) errors.push(`Narration is ${n} words; a beat needs at least ${BEAT_WORDS_MIN}.`);
  if (n > BEAT_WORDS_MAX) errors.push(`Narration is ${n} words; a beat can have at most ${BEAT_WORDS_MAX}.`);
  const longSentence = beat.narration.split(/(?<=[.!?।])\s+/).find((s) => words(s).length > 30);
  if (longSentence) warnings.push(`A sentence has ${words(longSentence).length} words; spoken sentences should be short.`);
  if (!beat.id) errors.push('The beat has no id.');
  if (beat.move === 'cold_call' && !beat.callOn) errors.push('A cold_call beat must say whom it asks (callOn).');
  if (beat.callOn && !new RegExp(`\\b${beat.callOn.first_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(beat.narration)) warnings.push(`The narration does not address ${beat.callOn.first_name} by name.`);

  const ops = Array.isArray(beat.ops) ? beat.ops : [];
  if (ops.length > MAX_OPS + 2) errors.push(`${ops.length} board items in one beat is too many (at most ${MAX_OPS}).`);
  else if (ops.length > MAX_OPS) warnings.push(`${ops.length} board items in one beat; the board holds about ${MAX_OPS}.`);
  const known = new Set(opts.knownIds ?? []);
  let lastAt = -1;
  ops.forEach((p, i) => {
    const where = `Op ${i + 1}`;
    if (!isObj(p) || !isObj(p.op)) { errors.push(`${where}: not a board op.`); return; }
    if (!Number.isInteger(p.at) || p.at < 0 || p.at > n) errors.push(`${where}: "at" is ${p.at}, but the narration has ${n} words (use 0 to ${n}).`);
    if (p.at < lastAt) warnings.push(`${where}: ops are not in word order.`); lastAt = Math.max(lastAt, p.at);
    const why: string[] = []; const again = readOp(p.op, why);
    if (!again) { errors.push(`${where}: ${why[0] ?? 'invalid'}.`); return; }
    if (targetOps.has(p.op.op)) {
      const t = (p.op as { target: string }).target;
      if (!known.has(t)) errors.push(`${where}: ${p.op.op} targets "${t}", which is not on the board at that point.`);
    }
    const id = (p.op as { id?: string }).id; if (id) known.add(id);
  });

  // safety + placeholders + style
  const texts = [beat.narration, beat.translations?.hi, beat.translations?.te, beat.question?.text, ...(beat.question?.options ?? []), ...ops.flatMap((p) => (isObj(p?.op) ? opTexts(p.op) : []))];
  const bad = unsafeText(texts, opts.grade); if (bad) errors.push(`Child safety: the beat failed the safety check (${bad}).`);
  const ph = leftoverPlaceholders([beat.narration, beat.translations, beat.ops, beat.question]); if (ph) errors.push(`${ph} leftover placeholder(s) in the beat.`);
  if (/[\[\]]/.test(beat.narration)) errors.push('The narration contains brackets; it must be plain spoken text.');
  const am = americanIn(beat.narration) ?? ops.map((p) => (isObj(p?.op) ? opTexts(p.op).map(americanIn).find(Boolean) : null)).find(Boolean); if (am) errors.push(`Not Indian English: "${am}".`);
  if (usesMathSingular(beat.narration)) warnings.push('Say "maths", not "math".');
  if (beat.question) errors.push(...questionProblems(beat.question, 'Beat question'));
  // cite-or-flag for answers
  if (beat.move === 'answer' && !(beat.sources ?? []).length && !ops.some((p) => p?.op?.op === 'parking')) errors.push('An answer must cite a source or be parked for the teacher.');
  return { ok: errors.length === 0, errors, warnings, words: n };
}

// ───────────────────────── prompts ─────────────────────────
export const OPS_GUIDE = `Board ops (NO coordinates — the board places everything). Each op is pinned to a narration word: {"at": wordIndex, "op": {...}}. "at" is the 0-based index of the word (split on spaces) at which the board acts; pin an op on, or one or two words before, the word the teacher says.
  {"op":"title","id":"t1","text":"max 8 words"}
  {"op":"line","id":"l1","text":"one short line","role":"rule"|"step"|"note"|"label","colour":"ink|blue|red|green|orange|purple|grey"}
  {"op":"math","id":"m1","latex":"\\\\frac{3}{4}"}  or  {"op":"math","id":"m2","steps":[{"latex":"2x+3=11","reason":"start"},{"latex":"2x=8","reason":"subtract 3"}]}
  {"op":"figure","id":"f1","kind":"numberline","spec":{"min":0,"max":1,"step":0.25,"marks":[{"value":0.5,"label":"1/2"}],"jumps":[{"from":0,"to":0.25,"label":"+1/4"}]},"caption":"short caption"}
     kinds and specs: numberline {min,max,step,marks[{value,label}],jumps[{from,to,label}]}; table {rows:[[text]]}; venn {sets:[{label,items[]}] (2-3),both[]}; timeline {events:[{when,label}]}; bars {values:[numbers 2-8],labels:[text]};
     graph {fns:[{expr:"2*x+1"}],axes:{x:[-5,5],y:[-5,5]}}; diagram {libraryId:"${Object.keys(DIAGRAMS).join('|')}",labels:[exact label names]}; sim {simId:"pendulum|projectile|fraction_pizza|place_value|reaction|number_balance"};
     shape {shape:"polygon|rect|circle|line|...",points:[[x,y],...] in a 0-600 by 0-400 box,label}; geometry {bbox,elements:[{el,parents,name}]}; image {assetId:"leaf|ship|bulb"}
  {"op":"callout","id":"c1","text":"short","tone":"key|warn|tip"}
  {"op":"point","target":"id"}  {"op":"highlight|circle|underline","target":"id","colour":"orange"}  {"op":"erase","target":"id"}
  {"op":"page","title":"..."}  {"op":"split","left":"Rule","right":"Example"}  {"op":"parking","text":"a student's question for later"}  {"op":"recap","points":["..."]}
Targets (point / highlight / circle / underline / erase) may only name an id that an EARLIER op in this beat created, or an id listed under "On the board now". Give an "id" to anything you will point at. At most ${MAX_OPS} ops; 3 to 6 is usual.`;

const personaLine = (p: TeacherPersona | undefined, bp: Blueprint) => {
  const name = clean(p?.name) || 'the teacher'; const hon = clean(p?.honorific);
  return `You are ${name}${hon ? ` (children say "${hon}")` : ''}, a ${p?.style ?? 'warm'} ${bp.board} Class ${bp.grade} ${bp.subject} teacher in an Indian school, teaching live on a smart board. A facilitator sits in the room.`;
};

export interface BeatPromptInput extends Omit<NextBeatRequest, 'blueprint'> { blueprint: Blueprint }
const shorten = (t: string, n: number) => { const w = words(t); return w.length > n ? `${w.slice(0, n).join(' ')} …` : t; };
const levelCount = (ss: StudentSnapshot[]) => (['support', 'core', 'stretch'] as const).map((l) => `${ss.filter((s) => s.present && s.level === l).length} ${l}`).join(', ');

export function beatContextFor(req: BeatPromptInput, decision: MoveDecision, id?: string): BeatContext {
  return { id: id ?? `b${decision.seedIndex}-${decision.move}`, move: decision.move, grade: req.blueprint.grade, seed: decision.seed, blueprint: req.blueprint, knownIds: req.boardIds ?? [], lang: req.lang, ...(decision.callOn ? { callOn: decision.callOn } : {}) };
}

/** The prompt that makes the fast model write the beat for `decision` (computed with chooseMove when not given). No contact data and no other child's details leave here: first names, levels and aggregate counts only. */
export function nextBeatPrompt(req: BeatPromptInput, snapshot: ClassSnapshot, decision?: MoveDecision): { system: string; prompt: string; decision: MoveDecision; ctx: BeatContext } {
  const bp = req.blueprint;
  const dec = decision ?? chooseMove({ blueprint: bp, seedIndex: req.seedIndex, history: req.history, lastCheck: req.lastCheck, lostCount: req.lostCount ?? snapshot.lostCount, students: snapshot.students, wantCallOn: req.wantCallOn, recentCallOns: req.recentCallOns, volunteers: req.volunteers });
  const seed = dec.seed;
  const students = snapshot.students ?? []; const present = students.filter((s) => s.present);
  const langName = req.lang === 'hi' ? 'simple Hindi (Devanagari script)' : req.lang === 'te' ? 'simple Telugu (Telugu script)' : '';
  const system = [
    personaLine(req.persona, bp),
    `You write ONE beat: about 20 to 40 seconds of speech (25 to 110 words, aim for 55 to 90 at ${req.persona?.paceWpm ?? 130} words per minute) and the board work that goes with it.`,
    'Reply with ONE JSON object only. No markdown, no commentary.',
    'Use ONLY the facts in "Facts you may use" below. Never invent a fact, a name or a number that is not there. If a fact is flagged "[Reviewer: check …]", teach it plainly but do not add details.',
    'Never shame a child. If a child or the class got something wrong, say "many of us mix this up" and teach it again kindly. Praise is specific ("you remembered to ...") and uses a first name only when one is given to you below.',
    TEACHER_STYLE,
  ].join('\n');

  const lines: string[] = [];
  lines.push(`Lesson: "${bp.topic}"${bp.chapter ? ` (${bp.chapter})` : ''}. Beat ${Math.min(dec.seedIndex + 1, bp.seeds.length)} of ${bp.seeds.length}.`);
  lines.push(`Learning goals: ${bp.goals.slice(0, 4).join(' | ')}`);
  const recent = (req.history ?? []).slice(-3);
  if (recent.length) lines.push('', 'What you said just before (do not repeat it):', ...recent.map((h) => `- (${h.move}) ${shorten(h.narration, 40)}`));

  lines.push('', `THIS BEAT — move: ${dec.move}.`);
  if (seed) lines.push(`Planned goal: ${seed.goal.replace(REVIEWER_FLAG, 'CHECK-FLAG:')}`);
  const bits: string[] = [];
  switch (dec.move) {
    case 'reexplain':
      bits.push(dec.missRate !== undefined ? `About ${Math.round(dec.missRate * 100)}% of the class missed the last check${dec.reteachSkill ? ` (skill: ${dec.reteachSkill})` : ''}. Teach that idea AGAIN in a different way — slower, with a new picture on the board.` : 'Several children tapped "I\'m lost". Slow down and explain the last idea again in a different way, with a new picture on the board.');
      if (dec.misconception) bits.push(`Name the likely mistake gently, as something many people do: "${dec.misconception.wrong}" — because ${dec.misconception.why || 'it looks right at first'}. Then give the fix: ${dec.misconception.fix}`);
      if (dec.analogy) bits.push(`Use this different analogy (you did not use it yet): ${dec.analogy}`); else bits.push('Use a new everyday Indian example you have not used yet (from the facts).');
      bits.push('End with a very small question for the whole class to check the new explanation (set "question" in your JSON: an mcq with 3 or 4 options, or numeric).');
      break;
    case 'prerequisite':
      bits.push(`The class is missing a skill from an earlier lesson: "${dec.prerequisite?.name}". Pause today's idea, teach just that skill in 2 or 3 sentences with one quick example, and say we will come back to today's idea in a moment.`);
      bits.push('End with a very small check question (set "question" in your JSON).');
      break;
    case 'cold_call': {
      const c = dec.callOn!;
      bits.push(`Ask ${c.first_name} by name${c.why === 'confidence' ? ' — an EASY question they can answer; give a small hint ready, and say "thank you, let us think together" if they are unsure' : c.why === 'stretch' ? ' — a harder question that stretches them' : c.why === 'revisit' ? ' — a gentle question on something they found tricky before, with a hint' : ' — they raised their hand'}. Start with the name, ask the question aloud, then give thinking time.`);
      bits.push('Ask it kindly: "Ananya, would you like to tell us...?" never "Ananya, you must know this".');
      break;
    }
    case 'ask_class': case 'challenge': case 'exit': case 'prior':
      bits.push('Ask the question below to the whole class aloud, in your own words, and give them time to answer on their tablets.');
      break;
    case 'pair_task': bits.push('Give a short task for two children sitting together (about 30 seconds). Say exactly what to do and what to share.'); break;
    case 'hook': bits.push('Open with something that makes children curious (a short everyday story or a question from Indian life). Do not start the teaching yet.'); break;
    case 'summarise': bits.push('Summarise the lesson in 3 short points using the recap points; ask children to say one thing they will remember.'); break;
    default: bits.push('Teach this step clearly, with the board work building up as you speak.');
  }
  if (dec.slowDown) bits.push('Speak slower than usual and use fewer new words.');
  if (dec.praise) bits.push(`Start with one short, specific word of praise for ${dec.praise} (the class did well on the last check), then go on.`);
  if (dec.stuck) bits.push('Some children are still unsure: end by telling them the facilitator will help them after class.');
  lines.push(...bits.map((b) => `- ${b}`));
  const q = seed?.checkId ? bp.checks?.[seed.checkId] : undefined;
  if (q && dec.move !== 'reexplain' && dec.move !== 'prerequisite') lines.push('', `The question (the board shows it as a poll; say it aloud, do NOT say the answer): ${q.text}${q.options?.length ? ` Options: ${q.options.join(' / ')}.` : ''}`);

  lines.push('', 'Facts you may use:');
  const ex = seed?.exampleId ? bp.examples.find((e) => e.id === seed.exampleId) : undefined;
  if (ex) lines.push(`- Worked example (${ex.context}): ${ex.text}${ex.answer ? ` Answer: ${ex.answer}.` : ''}`);
  if (dec.move === 'reexplain' || dec.move === 'prerequisite' || !ex) for (const e of bp.examples.filter((e) => e !== ex).slice(0, 2)) lines.push(`- Example (${e.context}): ${e.text}${e.answer ? ` Answer: ${e.answer}.` : ''}`);
  if (bp.misconceptions.length) lines.push(`- Common mistakes: ${bp.misconceptions.slice(0, 3).map((m) => `${m.wrong} → ${m.fix}`).join(' | ')}`);
  if (dec.move === 'summarise' && bp.recap.length) lines.push(`- Recap points: ${bp.recap.join(' | ')}`);
  if (seed?.sources?.length) lines.push(`- Sources for this beat: ${seed.sources.map((s) => s.ref).join('; ')}`);

  lines.push('', 'The class:');
  lines.push(`- ${present.length} children present (${levelCount(students)}); ${Math.max(0, Number(req.lostCount ?? snapshot.lostCount ?? 0))} tapped "I'm lost".`);
  if (req.boardIds?.length) lines.push(`- On the board now (you may point at these): ${req.boardIds.slice(-12).join(', ')}`);

  lines.push('', OPS_GUIDE, '');
  lines.push(`Return JSON: {"narration": string, "ops": [{"at": number, "op": {...}}], ${dec.move === 'reexplain' || dec.move === 'prerequisite' ? '"question": {"type":"mcq","text":string,"options":string[4],"answer":string (exact option text),"explain":string}, ' : ''}"thinkSec": number${langName ? `, "translations": {"${req.lang}": "the same narration in ${langName}"}` : ''}, "note": "one line for the facilitator"}`);
  lines.push('Rules: 25 to 110 words; short sentences; the first ops appear early (at 0 to 5) and the board keeps pace with the voice; do not write brackets or placeholders; spoken text only (say "x squared", not "x^2").');
  return { system, prompt: lines.join('\n'), decision: dec, ctx: beatContextFor(req, dec) };
}

// ───────────────────────── the safe beat ─────────────────────────
const MOVE_TEMPLATE: Partial<Record<Move, string>> = {
  hook: 'Let us begin with a small question to wake up our minds. Think about this for a moment, and keep it in your head as we go on.',
  prior: 'Before we start, let us remember what we already know. Look at the board and think quietly for a moment.',
  ask_class: 'Now it is your turn to think. Look at the question on the board, take your time, and answer on your tablet.',
  challenge: 'Here is a harder question for you. Take your time, think it through step by step, and answer on your tablet.',
  exit: 'Let us finish with a short question. Think carefully and answer on your tablet. This helps me know what to practise next.',
  summarise: 'Let us pull everything together. We will go over the main points once more, slowly, so that you can remember them.',
  reexplain: 'Many of us find this part tricky, and that is perfectly fine. Let us go over it once more, slowly, and look at the board together.',
  prerequisite: 'Let us first remember an earlier idea that will help us here. Look at the board and follow along slowly.',
  cold_call: 'I would like to hear from one of you now. Take your time, and if you are not sure, we will think about it together.',
  pair_task: 'Turn to the friend sitting next to you. Talk about the task on the board for half a minute, and then be ready to share.',
};
/** A plain, safe beat built from the seed's goal. Used when the model fails or its beat does not validate. Always passes validateBeat. */
export function templateBeat(dec: Pick<MoveDecision, 'move' | 'seed' | 'callOn' | 'seedIndex'>, bp: Blueprint, opts: { id?: string; lang?: Lang } = {}): Beat {
  const seed = dec.seed;
  const goalRaw = clean(seed?.goal ?? '').replace(/\[Reviewer:[^\]]*\]\s*/gi, '');
  const goal = shorten(goalRaw.replace(/[\[\]]/g, ''), 40).replace(/\s*…$/, '');
  const sentence = goal ? (/[.!?]$/.test(goal) ? goal : `${goal}.`) : '';
  const intro = dec.callOn ? `${dec.callOn.first_name}, ` : '';
  const body = MOVE_TEMPLATE[dec.move] ?? 'Let us look at this idea together. Watch the board carefully, and listen to each step.';
  const lead = dec.move === 'summarise' || dec.move === 'reexplain' || dec.move === 'prerequisite' || ['explain', 'example', 'worked'].includes(dec.move) || !MOVE_TEMPLATE[dec.move] ? `${sentence} ${body}` : `${body} ${sentence}`;
  let narration = `${intro}${lead}`.replace(/\s+/g, ' ').trim();
  if (dec.callOn) narration = `${dec.callOn.first_name}, ${narration.replace(new RegExp(`^${dec.callOn.first_name},\\s*`), '').replace(/^./, (c) => c.toLowerCase())}`;
  while (words(narration).length < BEAT_WORDS_MIN) narration += ' Let us go slowly and look at it together.';
  if (words(narration).length > BEAT_WORDS_MAX) narration = words(narration).slice(0, BEAT_WORDS_MAX).join(' ');
  const ops: PinnedOp[] = [{ at: 0, op: { op: 'title', id: 'topic', text: shorten(bp.topic, 8).replace(/\s*…$/, '') } }];
  const q = seed?.checkId ? bp.checks?.[seed.checkId] : undefined;
  const beat: Beat = { id: opts.id ?? `b${dec.seedIndex}-${dec.move}`, move: dec.move, narration, ops, ...(q && dec.move !== 'reexplain' && dec.move !== 'prerequisite' ? { question: q } : {}), ...(dec.callOn ? { callOn: dec.callOn } : {}) };
  if (THINK[dec.move]) beat.thinkSec = THINK[dec.move];
  if (seed?.skill) beat.skill = seed.skill;
  if (seed?.sources?.length) beat.sources = seed.sources;
  beat.note = hasReviewerFlag(seed?.goal) ? 'Safe template beat; the planned step is flagged for review.' : 'Safe template beat (the AI was not available for this step).';
  return beat;
}

/** The beat to use when the AI path fails: the seed's own pre-built beat (verified content) when it validates, else the safe template. */
export function fallbackBeat(dec: MoveDecision, bp: Blueprint, opts: { id?: string; lang?: Lang } = {}): { beat: Beat; source: 'seed' | 'template' } {
  const pre = dec.seed?.beat;
  if (pre && dec.move === dec.seed?.move && !dec.callOn) {
    const beat: Beat = { ...pre, id: opts.id ?? pre.id ?? `b${dec.seedIndex}-${dec.move}`, move: dec.move };
    if (dec.seed?.checkId && bp.checks?.[dec.seed.checkId] && !beat.question) beat.question = bp.checks[dec.seed.checkId];
    if (validateBeat(beat, { grade: bp.grade, knownIds: collectIds(beat) }).ok) return { beat, source: 'seed' };
  }
  return { beat: templateBeat(dec, bp, opts), source: 'template' };
}
function collectIds(beat: Beat): string[] { return beat.ops.map((p) => (p.op as { id?: string }).id).filter((x): x is string => !!x); }
