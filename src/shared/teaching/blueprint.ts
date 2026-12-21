// Teaching Blueprint: made once per topic (several parallel strong-model calls), stitched, validated, reviewed, then reused.
//   blueprintPrompt / blueprintCalls  — the prompts (one "core" call + two "seeds" calls)
//   parseBlueprint / parseCorePart / parseSeedsPart — tolerant readers (repair, defaults, prune dangling references)
//   stitchBlueprint                    — joins the parts into one Blueprint (flags every unsourced fact for the reviewer)
//   validateBlueprint                  — the quality gate (>= 3 goals, 2 misconceptions, 3 Indian examples, 5 checks, a full lesson shape)
//   generateBlueprint                  — runs the calls in parallel through any `complete` function, retries a bad part once
// Pure TypeScript: no network of its own (the caller supplies `complete`), so it runs in tests and in Deno.
import { BEAT_WORDS_MAX, type Beat, type Blueprint, type BeatSeed, type Misconception, type Move, type Source } from './types.ts';
import { safetyCheck } from '../safety.ts';
import {
  americanIn, asArr, clean, hasReviewerFlag, isObj, leftoverPlaceholders, questionProblems, readJsonObject, readQuestion, REVIEWER_FLAG, TeachParseError,
} from './json.ts';

export interface TextbookExcerpt { ref: string; text: string }
export interface BlueprintParams {
  topic: string; chapter?: string; grade: number; subject: string; board?: string; durationMin?: number;
  /** Loaded textbook text for the chapter. Seeds may only cite these refs. */
  textbook?: TextbookExcerpt[];
  /** Syllabus node id (a valid "syllabus" citation). */
  nodeId?: string;
}
export type BlueprintPart = 'core' | 'first' | 'second';
export interface PartCall { part: BlueprintPart; system: string; prompt: string; tier: 'strong'; maxTokens: number }

export const MOVES: readonly Move[] = ['hook', 'prior', 'explain', 'example', 'worked', 'ask_class', 'cold_call', 'pair_task', 'reexplain', 'prerequisite', 'challenge', 'summarise', 'transition', 'recap', 'exit', 'answer'];
const MOVE_SET = new Set<string>(MOVES);
/** Moves that state facts (each needs a source or a reviewer flag). */
export const FACTUAL_MOVES = new Set<Move>(['explain', 'example', 'worked', 'reexplain', 'prerequisite', 'challenge']);
const CHECK_MOVES = new Set<Move>(['ask_class', 'challenge', 'exit']);

/** The style rules every writer prompt shares. */
export const TEACHER_STYLE = [
  'Voice: a calm, warm Indian teacher speaking at about 130 words per minute. Simple Indian English: short sentences (about 10 to 15 words), one idea at a time, words a child of that class already knows.',
  'No American idioms or words (no "awesome", "guys", "dollars", "candy", "recess", "soccer"). Say "maths", not "math".',
  'Indian context: rupees (₹), kirana shops, cricket, trains and buses, festivals (Diwali, Holi, Eid, Pongal, Ugadi), mangoes, rotis, auto-rickshaws, monsoon, Indian names (Asha, Ravi, Meena, Imran, Lakshmi). Use the metric system and lakh / crore for big numbers.',
  'Child safety: kind and encouraging, never shame a child; nothing violent, sexual, frightening, political or religiously divisive; no links, phone numbers, brands or real students\' names.',
].join('\n');

// ───────────────────────── the plan of beats ─────────────────────────
/** How many beats a period of this length needs: 28 for 30 minutes up to 45 for 45 minutes (each beat is 20–40 seconds plus think time). */
export function seedCountFor(durationMin: number): number {
  const d = Number.isFinite(durationMin) ? durationMin : 40;
  return Math.max(20, Math.min(50, Math.round(28 + (d - 30) * (17 / 15))));
}
export interface SpineItem { id: string; move: Move; checkId?: string; exampleId?: string }
const CYCLE_A: Move[] = ['explain', 'explain', 'example', 'ask_class', 'explain', 'worked', 'worked', 'ask_class'];
const CYCLE_B: Move[] = ['explain', 'explain', 'example', 'ask_class', 'explain', 'worked', 'pair_task', 'ask_class'];
/**
 * The fixed order of moves for a period (code decides the shape, the model fills in what each beat must achieve):
 * hook → prior → ask_class, then cycles of explain / example / worked / ask_class, then challenge → summarise → exit.
 */
export function seedSpine(durationMin: number): SpineItem[] {
  const n = seedCountFor(durationMin);
  const head: Move[] = ['hook', 'prior', 'ask_class'];
  const tail: Move[] = ['challenge', 'summarise', 'exit'];
  const body: Move[] = []; const exampleOf: number[] = [];
  for (let cycle = 0; body.length < n - head.length - tail.length; cycle++) {
    for (const m of cycle % 2 ? CYCLE_B : CYCLE_A) { if (body.length >= n - head.length - tail.length) break; body.push(m); exampleOf.push(cycle % 4 + 1); }
  }
  if (body.length && body[body.length - 1] !== 'ask_class') body[body.length - 1] = 'ask_class';
  const moves = [...head, ...body, ...tail];
  let c = 0;
  return moves.map((move, i) => {
    const item: SpineItem = { id: `s${String(i + 1).padStart(2, '0')}`, move };
    if (CHECK_MOVES.has(move)) item.checkId = `c${++c}`;
    const bi = i - head.length;
    if ((move === 'example' || move === 'worked') && bi >= 0 && bi < exampleOf.length) item.exampleId = `ex${exampleOf[bi]}`;
    return item;
  });
}
/** The two halves of the spine written by the two parallel "seeds" calls. */
export function spineHalves(durationMin: number): [SpineItem[], SpineItem[]] {
  const sp = seedSpine(durationMin); const mid = Math.ceil(sp.length / 2);
  return [sp.slice(0, mid), sp.slice(mid)];
}

// ───────────────────────── prompts ─────────────────────────
const slug = (s: string) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const durationOf = (p: BlueprintParams) => Math.max(20, Math.min(60, Math.round(p.durationMin ?? 40)));
const boardOf = (p: BlueprintParams) => clean(p.board) || 'CBSE';

function context(p: BlueprintParams): string {
  const lines = [`Topic: "${clean(p.topic)}"${p.chapter ? ` (chapter: ${clean(p.chapter)})` : ''}`, `Class ${p.grade} ${clean(p.subject)}, ${boardOf(p)}. One period of ${durationOf(p)} minutes.`];
  const tb = (p.textbook ?? []).filter((t) => clean(t.text)).slice(0, 14);
  if (tb.length) lines.push('', 'Textbook excerpts you may cite (use the ref in brackets exactly):', ...tb.map((t) => `[${clean(t.ref)}] ${clean(t.text).slice(0, 700)}`));
  else lines.push('', 'No textbook text has been loaded for this topic: you may teach standard content for this class, but every seed that states a fact must have an empty "sources" list and its goal must begin with "[Reviewer: check …naming the fact…]".');
  return lines.join('\n');
}
const sysFor = (p: BlueprintParams) => [
  `You are a master ${clean(p.subject)} teacher in India (${boardOf(p)}, Class ${p.grade}) planning one period for an AI teacher who teaches on a smart board while a facilitator sits in the room.`,
  'Reply with ONE JSON object only. No markdown, no commentary, no code fences.',
  'Accuracy: use only facts that are in the NCERT / board textbook for this class. If you are not sure of a fact, write "[Reviewer: check …]" naming it, instead of guessing.',
  'Never leave placeholders such as "[Reviewer: write …]", "TODO", "...", "<topic>" or "[insert …]" in the output: every field must be real teaching content.',
  TEACHER_STYLE,
].join('\n');

const QUESTION_SHAPE = `Question = { "id": checkId, "type": "mcq"|"numeric"|"short", "text": string (as the teacher would ask it aloud), "options": string[4] (mcq only; wrong options are real misconceptions), "answer": string (mcq: the exact text of the correct option; numeric: the number; short: accepted answer), "hint": string, "explain": string (why, in one sentence), "skill": string, "marks": 1 }`;

export function blueprintPrompt(p: BlueprintParams, part: BlueprintPart = 'core'): { system: string; prompt: string } {
  const system = sysFor(p);
  if (part === 'core') {
    const prompt = [
      `Plan the teaching material for this period.`, '', context(p), '',
      'Return JSON in exactly this shape:',
      `{
  "goals": string[],            // 3 to 5 learning goals, student-friendly ("I can add fractions with different denominators")
  "prerequisites": [{ "skill": string, "name": string }],   // 1 to 4 skills a child must already have; "skill" is a short lowercase id like "equivalent-fractions"
  "misconceptions": [{ "wrong": string, "why": string, "fix": string }],   // 3 to 4 common mistakes: what the child says or does, why it happens, how to correct it
  "examples": [{ "id": "ex1", "text": string, "answer": string, "context": string }],   // exactly 4, ids ex1..ex4, easy to hard, in teaching order; "context" is a short label of the Indian setting, e.g. "kirana shop"
  "analogies": string[],        // 3 different everyday analogies for the main idea (used when the class does not get the first explanation)
  "recap": string[],            // 3 to 5 short points to remember
  "dinner": string[]            // 2 or 3 questions a parent can ask the child at dinner
}`,
      '', 'Rules:',
      '1. At least 3 of the 4 examples must be set in an Indian everyday context (rupees, kirana shop, cricket, trains, festivals, mangoes, rotis, auto-rickshaws...) and must be solvable with numbers the class can handle.',
      '2. ex1 is simple, ex2 standard, ex3 is a real-life problem, ex4 shows a common mistake being avoided.',
      '3. Misconceptions must be the real ones for this topic that teachers see in Indian classrooms; give the fix as what the teacher says next.',
      '4. Every string is real content, ready to be spoken or shown to a child. Return the JSON object only.',
    ].join('\n');
    return { system, prompt };
  }
  const [a, b] = spineHalves(durationOf(p));
  const mine = part === 'first' ? a : b;
  const all = [...a, ...b];
  const outline = all.map((s) => `${s.id}:${s.move}`).join(' ');
  const needChecks = mine.filter((s) => s.checkId).map((s) => s.checkId!);
  const slice = mine.map((s) => `{"id":"${s.id}","move":"${s.move}"${s.checkId ? `,"checkId":"${s.checkId}"` : ''}${s.exampleId ? `,"exampleId":"${s.exampleId}"` : ''}}`).join('\n');
  const prompt = [
    `Plan the beats ${mine[0].id} to ${mine[mine.length - 1].id} of this period (${part === 'first' ? 'the FIRST half' : 'the SECOND half'}). A beat is 20 to 40 seconds of teaching on the smart board.`, '', context(p), '',
    `Whole period, in order (another writer plans the other half in parallel, so keep your half self-contained and do not repeat what the other half would cover): ${outline}`,
    part === 'first' ? 'You open the period: a hook, then the prior knowledge check, then the first ideas.' : 'You carry the lesson on from the middle: more ideas and worked examples, then the challenge, the summary and the exit ticket.',
    'Examples ex1..ex4 are written by another writer (easy to hard, Indian everyday contexts); a beat with an "exampleId" works through that example, so say what skill it practises rather than copying numbers.',
    '', 'Your beats (keep id and move exactly):', slice, '',
    'Return JSON in exactly this shape:',
    `{
  "seeds": [{ "id": string, "goal": string, "skill": string, "sources": [{ "type": "textbook", "ref": string }] }],
  "checks": { ${needChecks.map((c) => `"${c}": Question`).join(', ')} }
}
${QUESTION_SHAPE}`,
    '', 'Rules:',
    `1. One seed for every beat listed above, same id, in the same order. "goal" says what the beat must achieve in one or two sentences (what the teacher explains or asks, which picture or working goes on the board). It must make sense on its own.`,
    '2. "skill" is a short lowercase skill name (for example "add-fractions-unlike-denominators").',
    '3. "sources": cite the excerpt refs the beat relies on. A beat that states a fact but has no excerpt to cite must have "sources": [] and its goal must begin with "[Reviewer: check …naming the fact…]". Never invent a ref.',
    needChecks.length ? `4. Write the check questions ${needChecks.join(', ')} for the beats that have a checkId: a question the teacher can put to the whole class as a poll. Use "mcq" with 4 options where one wrong option is the typical misconception; "numeric" is fine for calculations. The question is about what that beat taught. The exit ticket is a little harder than the other checks.` : '4. No check questions are needed in this half: return "checks": {}.',
    '5. ask_class / challenge / exit beats are the moments the teacher stops and asks the class; "pair_task" is a short task for two children sitting together; "worked" shows a full solution step by step on the board.',
    '6. No leftover placeholders anywhere. Return the JSON object only.',
  ].join('\n');
  return { system, prompt };
}

/** The three parallel strong-model calls for a blueprint. */
export function blueprintCalls(p: BlueprintParams): PartCall[] {
  return (['core', 'first', 'second'] as BlueprintPart[]).map((part) => ({ part, ...blueprintPrompt(p, part), tier: 'strong' as const, maxTokens: part === 'core' ? 5000 : 7000 }));
}

// ───────────────────────── reading model replies ─────────────────────────
export interface CorePart { goals: string[]; prerequisites: { skill: string; name: string }[]; misconceptions: Misconception[]; examples: Blueprint['examples']; analogies: string[]; recap: string[]; dinner: string[] }
export interface SeedsPart { seeds: { id: string; goal: string; skill?: string; sources: Source[] }[]; checks: Blueprint['checks'] }

const stringList = (v: unknown, max = 12): string[] => asArr(v).map((x) => (isObj(x) ? clean(x.text ?? x.goal ?? x.name) : clean(x))).filter(Boolean).slice(0, max);

export function parseCorePart(text: string): CorePart {
  const d = readJsonObject(text, 'the blueprint basics');
  const prerequisites = asArr(d.prerequisites).map((x, i) => {
    if (typeof x === 'string') return { skill: slug(x), name: clean(x) };
    if (!isObj(x)) return null;
    const name = clean(x.name ?? x.skill); return name ? { skill: slug(clean(x.skill) || name) || `p${i + 1}`, name } : null;
  }).filter((x): x is { skill: string; name: string } => !!x).slice(0, 6);
  const misconceptions = asArr(d.misconceptions).filter(isObj).map((m) => ({ wrong: clean(m.wrong ?? m.mistake), why: clean(m.why ?? m.reason), fix: clean(m.fix ?? m.correction) })).filter((m) => m.wrong && m.fix).slice(0, 8);
  const examples = asArr(d.examples).filter(isObj).map((e, i) => ({ id: clean(e.id) || `ex${i + 1}`, text: clean(e.text ?? e.question), ...(clean(e.answer) ? { answer: clean(e.answer) } : {}), context: clean(e.context) })).filter((e) => e.text).slice(0, 8);
  const seenIds = new Set<string>();
  for (const e of examples) { let id = e.id; while (seenIds.has(id)) id += '_'; e.id = id; seenIds.add(id); }
  const part: CorePart = { goals: stringList(d.goals, 8), prerequisites, misconceptions, examples, analogies: stringList(d.analogies, 8), recap: stringList(d.recap ?? d.recap_points, 8), dinner: stringList(d.dinner, 5) };
  if (!part.goals.length && !part.examples.length && !part.misconceptions.length) throw new TeachParseError('The reply has no goals, misconceptions or examples.');
  return part;
}

/** Sources that point at something real: a supplied excerpt, the syllabus node or the topic itself. Anything else is dropped (the seed is then flagged). */
export function cleanSources(raw: unknown, p: BlueprintParams): Source[] {
  const refs = new Set((p.textbook ?? []).map((t) => clean(t.ref).toLowerCase()));
  const syl = new Set([p.nodeId, p.topic, p.chapter].filter(Boolean).map((x) => clean(x).toLowerCase()));
  const out: Source[] = []; const seen = new Set<string>();
  for (const s of asArr(raw)) {
    const o = typeof s === 'string' ? { type: 'textbook', ref: s } : s;
    if (!isObj(o)) continue;
    const type = o.type === 'syllabus' || o.type === 'question_bank' ? o.type : 'textbook';
    const ref = clean(o.ref).replace(/^\[|\]$/g, '');
    if (!ref) continue;
    const ok = type === 'textbook' ? refs.has(ref.toLowerCase()) : type === 'syllabus' ? syl.has(ref.toLowerCase()) : false;
    if (!ok || seen.has(`${type}:${ref}`)) continue;
    seen.add(`${type}:${ref}`);
    out.push({ type, ref, ...(clean(o.label) ? { label: clean(o.label) } : {}) });
  }
  return out;
}

export function parseSeedsPart(text: string, p: BlueprintParams): SeedsPart {
  const d = readJsonObject(text, 'the beat plan');
  const seeds = asArr(d.seeds ?? d.beats).filter(isObj).map((s, i) => ({
    id: clean(s.id) || `s${String(i + 1).padStart(2, '0')}`, goal: clean(s.goal ?? s.text), ...(clean(s.skill) ? { skill: slug(clean(s.skill)) } : {}), sources: cleanSources(s.sources, p),
  })).filter((s) => s.goal);
  const checks: Blueprint['checks'] = {};
  const rawChecks = Array.isArray(d.checks) ? Object.fromEntries(d.checks.filter(isObj).map((q, i) => [clean(q.id) || `c${i + 1}`, q])) : isObj(d.checks) ? d.checks : {};
  for (const [id, q] of Object.entries(rawChecks)) { const r = readQuestion(q, id); if (r) checks[id] = r; }
  if (!seeds.length) throw new TeachParseError('The reply has no beats.');
  return { seeds, checks };
}

// ───────────────────────── stitching ─────────────────────────
export interface Parts { core: CorePart; first: SeedsPart; second: SeedsPart }

/** Joins the three parts into one Blueprint. The spine fixes ids and moves; missing / unsourced facts are flagged for the reviewer. */
export function stitchBlueprint(p: BlueprintParams, parts: Parts): Blueprint {
  const dur = durationOf(p);
  const spine = seedSpine(dur);
  const byId = new Map<string, SeedsPart['seeds'][number]>();
  for (const s of [...parts.first.seeds, ...parts.second.seeds]) if (!byId.has(s.id)) byId.set(s.id, s);
  const checks: Blueprint['checks'] = { ...parts.first.checks, ...parts.second.checks };
  const exampleIds = new Set(parts.core.examples.map((e) => e.id));
  const seeds: BeatSeed[] = spine.map((sp) => {
    const got = byId.get(sp.id);
    let goal = got?.goal ?? `Continue teaching "${clean(p.topic)}" at this step.`;
    const sources = got?.sources ?? [];
    if (FACTUAL_MOVES.has(sp.move) && !sources.length && !hasReviewerFlag(goal)) goal = `${REVIEWER_FLAG} that this step matches the textbook] ${goal}`;
    if (!got && !hasReviewerFlag(goal)) goal = `${REVIEWER_FLAG} this step: the planner left it empty] ${goal}`;
    const seed: BeatSeed = { id: sp.id, move: sp.move, goal };
    if (got?.skill) seed.skill = got.skill;
    if (sources.length) seed.sources = sources;
    if (sp.checkId && checks[sp.checkId]) seed.checkId = sp.checkId;
    if (sp.exampleId && exampleIds.has(sp.exampleId)) seed.exampleId = sp.exampleId;
    return seed;
  });
  const bp: Blueprint = {
    v: 2, topic: clean(p.topic), ...(p.chapter ? { chapter: clean(p.chapter) } : {}), grade: Number(p.grade), subject: clean(p.subject), board: boardOf(p), durationMin: dur,
    goals: parts.core.goals, prerequisites: parts.core.prerequisites, misconceptions: parts.core.misconceptions, examples: parts.core.examples, analogies: parts.core.analogies,
    checks, seeds, recap: parts.core.recap, ...(parts.core.dinner.length ? { dinner: parts.core.dinner } : {}), tier: 'B',
  };
  return bp;
}

// ───────────────────────── parse a whole Blueprint ─────────────────────────
/**
 * Reads a whole Blueprint (JSON text) tolerantly: repairs small JSON slips, fills defaults, drops malformed items and prunes dangling
 * references (a seed pointing at a missing check / example, worksheet ids with no question). Throws TeachParseError when it is not a blueprint.
 */
export function parseBlueprint(text: string, defaults: Partial<Pick<Blueprint, 'topic' | 'grade' | 'subject' | 'board' | 'durationMin' | 'chapter'>> = {}): Blueprint {
  let d = readJsonObject(text, 'a blueprint');
  if (!Array.isArray(d.seeds) && isObj(d.blueprint)) d = d.blueprint;
  return normaliseBlueprint(d, defaults);
}

export function normaliseBlueprint(d: Record<string, any>, defaults: Partial<Pick<Blueprint, 'topic' | 'grade' | 'subject' | 'board' | 'durationMin' | 'chapter'>> = {}): Blueprint {
  const errors: string[] = [];
  const gradeRaw = d.grade ?? defaults.grade; const grade = typeof gradeRaw === 'string' ? Number(gradeRaw.replace(/\D/g, '')) : Number(gradeRaw);
  if (!Number.isFinite(grade) || grade < 1 || grade > 12) errors.push('grade is missing or not 1 to 12.');
  const topic = clean(d.topic ?? defaults.topic); if (!topic) errors.push('topic is missing.');
  const subject = clean(d.subject ?? defaults.subject); if (!subject) errors.push('subject is missing.');
  if (!Array.isArray(d.seeds)) errors.push('seeds must be a list.');
  if (errors.length) throw new TeachParseError(`This is not a readable blueprint: ${errors.join(' ')}`, errors);

  const examples = asArr(d.examples).filter(isObj).map((e, i) => ({ id: clean(e.id) || `ex${i + 1}`, text: clean(e.text), ...(clean(e.answer) ? { answer: clean(e.answer) } : {}), context: clean(e.context) })).filter((e) => e.text);
  const exIds = new Set<string>(); for (const e of examples) { while (exIds.has(e.id)) e.id += '_'; exIds.add(e.id); }
  const checks: Blueprint['checks'] = {};
  const rawChecks = Array.isArray(d.checks) ? Object.fromEntries(d.checks.filter(isObj).map((q, i) => [clean(q.id) || `c${i + 1}`, q])) : isObj(d.checks) ? d.checks : {};
  for (const [id, q] of Object.entries(rawChecks)) { const r = readQuestion(q, id); if (r) checks[id] = r; }

  const seenSeed = new Set<string>();
  const seeds: BeatSeed[] = asArr(d.seeds).filter(isObj).map((s, i) => {
    let id = clean(s.id) || `s${String(i + 1).padStart(2, '0')}`; while (seenSeed.has(id)) id += '_'; seenSeed.add(id);
    const move = (MOVE_SET.has(s.move) ? s.move : 'explain') as Move;
    const seed: BeatSeed = { id, move, goal: clean(s.goal) };
    if (clean(s.skill)) seed.skill = clean(s.skill);
    const sources = asArr(s.sources).filter(isObj).filter((x) => ['textbook', 'syllabus', 'question_bank'].includes(x.type) && clean(x.ref)).map((x) => ({ type: x.type, ref: clean(x.ref), ...(clean(x.label) ? { label: clean(x.label) } : {}) } as Source));
    if (sources.length) seed.sources = sources;
    if (clean(s.checkId) && checks[clean(s.checkId)]) seed.checkId = clean(s.checkId);   // prune dangling
    if (clean(s.exampleId) && exIds.has(clean(s.exampleId))) seed.exampleId = clean(s.exampleId);
    if (isObj(s.beat) && typeof s.beat.narration === 'string' && Array.isArray(s.beat.ops)) seed.beat = s.beat as Beat;
    return seed;
  });
  const wsq: Blueprint['worksheetQuestions'] = {};
  for (const [id, q] of Object.entries(isObj(d.worksheetQuestions) ? d.worksheetQuestions : {})) { const r = readQuestion(q, id); if (r) wsq[id] = r; }
  const ws = isObj(d.worksheets) ? (Object.fromEntries((['support', 'core', 'stretch'] as const).map((k) => [k, asArr(d.worksheets[k]).map(clean).filter((id) => wsq[id])])) as { support: string[]; core: string[]; stretch: string[] }) : undefined;

  const bp: Blueprint = {
    v: 2, topic, ...(clean(d.chapter ?? defaults.chapter) ? { chapter: clean(d.chapter ?? defaults.chapter) } : {}), grade, subject, board: clean(d.board ?? defaults.board) || 'CBSE',
    durationMin: Number(d.durationMin ?? defaults.durationMin) > 0 ? Number(d.durationMin ?? defaults.durationMin) : 40,
    goals: stringList(d.goals, 8),
    prerequisites: asArr(d.prerequisites).map((x) => (typeof x === 'string' ? { skill: slug(x), name: clean(x) } : isObj(x) && clean(x.name ?? x.skill) ? { skill: clean(x.skill) || slug(clean(x.name)), name: clean(x.name ?? x.skill) } : null)).filter((x): x is { skill: string; name: string } => !!x),
    misconceptions: asArr(d.misconceptions).filter(isObj).map((m) => ({ wrong: clean(m.wrong), why: clean(m.why), fix: clean(m.fix) })).filter((m) => m.wrong),
    examples, analogies: stringList(d.analogies, 8), checks, seeds,
    ...(ws && Object.keys(wsq).length ? { worksheets: ws, worksheetQuestions: wsq } : {}),
    recap: stringList(d.recap, 8), ...(stringList(d.dinner, 5).length ? { dinner: stringList(d.dinner, 5) } : {}), tier: d.tier === 'A' ? 'A' : 'B',
  };
  return bp;
}

// ───────────────────────── validation ─────────────────────────
export interface BlueprintChecks { ok: boolean; errors: string[]; warnings: string[]; stats: { seeds: number; checks: number; examples: number; goals: number; misconceptions: number; estMinutes: number; flagged: number; placeholders: number } }
const INDIAN = /₹|\brs\.?\s?\d|rupee|lakh|crore|kirana|cricket|\bipl\b|train|railway|station|bus\b|auto[-\s]?rickshaw|rickshaw|festival|diwali|deepavali|holi\b|eid|pongal|ugadi|onam|dussehra|rakhi|raksha|navratri|ganesh|christmas|baisakhi|lohri|mango|roti|chapati|paratha|dosa|idli|samosa|laddu|jalebi|biryani|sabzi|dal\b|rice|chai|tea stall|village|farmer|monsoon|mela|bazaar|market|sari|kurta|tiffin|school bus|hyderabad|delhi|mumbai|chennai|kolkata|bengaluru|bangalore|telangana|india|ganga|himalaya|asha|ravi|meena|imran|lakshmi|priya|arjun|kavya|rahul|anita|sunil|fatima|gurpreet|kiran|suresh|ramesh|sita|geeta|rohan|aman|neha|pooja|vikram|ayesha|sachin|dhoni|kohli/i;
const expectedOrder: Move[] = ['hook', 'prior', 'explain', 'ask_class', 'challenge', 'summarise', 'exit'];

export function validateBlueprint(bp: Blueprint): BlueprintChecks {
  const errors: string[] = []; const warnings: string[] = [];
  const stats = { seeds: 0, checks: 0, examples: 0, goals: 0, misconceptions: 0, estMinutes: 0, flagged: 0, placeholders: 0 };
  if (!isObj(bp) || bp.v !== 2) return { ok: false, errors: ['This is not a Blueprint v2.'], warnings, stats };
  const grade = bp.grade;
  if (!clean(bp.topic)) errors.push('The topic is missing.');
  if (!clean(bp.subject)) errors.push('The subject is missing.');
  if (!(bp.durationMin >= 20 && bp.durationMin <= 60)) errors.push(`durationMin is ${bp.durationMin}; a period is 20 to 60 minutes.`);

  const goals = bp.goals ?? []; stats.goals = goals.length;
  if (goals.length < 3) errors.push(`Learning goals: at least 3 are needed (found ${goals.length}).`);
  if (!(bp.prerequisites ?? []).length) warnings.push('No prerequisite skills are listed, so the teacher cannot insert a prerequisite beat.');
  const miscs = (bp.misconceptions ?? []).filter((m) => m.wrong && m.fix); stats.misconceptions = miscs.length;
  if (miscs.length < 2) errors.push(`Misconceptions: at least 2 (each with the mistake and its fix) are needed (found ${miscs.length}).`);
  const exs = bp.examples ?? []; stats.examples = exs.length;
  const indian = exs.filter((e) => INDIAN.test(`${e.context} ${e.text}`));
  if (exs.length < 3) errors.push(`Examples: at least 3 worked examples are needed (found ${exs.length}).`);
  else if (indian.length < 3) errors.push(`Examples: at least 3 must be set in an Indian everyday context (found ${indian.length}).`);
  if ((bp.analogies ?? []).length < 1) warnings.push('No analogies: the teacher has only the blueprint explanation when it has to re-teach.');
  if ((bp.recap ?? []).length < 3) warnings.push('The recap has fewer than 3 points.');

  // checks
  const checkIds = Object.keys(bp.checks ?? {});
  let validChecks = 0;
  for (const id of checkIds) { const problems = questionProblems(bp.checks[id], `Check "${id}"`); if (problems.length) errors.push(...problems); else validChecks++; }
  stats.checks = validChecks;
  if (validChecks < 5) errors.push(`Check questions: at least 5 valid checks are needed (found ${validChecks}).`);

  // seeds
  const seeds = bp.seeds ?? []; stats.seeds = seeds.length;
  const want = seedCountFor(bp.durationMin);
  if (seeds.length < Math.floor(want * 0.8) || seeds.length > Math.ceil(want * 1.5)) errors.push(`Seeds: a ${bp.durationMin}-minute period needs about ${want} beats (found ${seeds.length}).`);
  const ids = new Set<string>();
  for (const s of seeds) { if (ids.has(s.id)) errors.push(`Duplicate seed id "${s.id}".`); ids.add(s.id); }
  const first = (m: Move) => seeds.findIndex((s) => s.move === m);
  for (const m of expectedOrder) if (first(m) < 0) errors.push(`Shape: the plan has no "${m}" beat.`);
  if (seeds.length && seeds[0].move !== 'hook') errors.push('Shape: the first beat must be the hook.');
  if (seeds.length && seeds[seeds.length - 1].move !== 'exit') errors.push('Shape: the last beat must be the exit ticket.');
  if (!seeds.some((s) => s.move === 'example' || s.move === 'worked')) errors.push('Shape: the plan needs an example or a worked beat.');
  if (expectedOrder.every((m) => first(m) >= 0)) {
    const iExplain = first('explain'); const iAskAfter = seeds.findIndex((s, i) => i > iExplain && s.move === 'ask_class');
    const chain: [string, number][] = [['hook', first('hook')], ['prior', first('prior')], ['explain', iExplain], ['ask_class', iAskAfter], ['challenge', first('challenge')], ['summarise', first('summarise')], ['exit', first('exit')]];
    if (iAskAfter < 0) errors.push('Shape: the class is never asked a question after the first explanation.');
    else for (let i = 1; i < chain.length; i++) if (chain[i][1] < chain[i - 1][1]) { errors.push(`Shape: "${chain[i][0]}" comes before "${chain[i - 1][0]}"; the order is hook, prior, explain, ask_class, challenge, summarise, exit.`); break; }
  }
  let secs = 0;
  for (const s of seeds) {
    const where = `Seed ${s.id}`;
    if (!clean(s.goal)) errors.push(`${where}: the goal is empty.`);
    if (!MOVE_SET.has(s.move)) errors.push(`${where}: unknown move "${s.move}".`);
    if (CHECK_MOVES.has(s.move) && !(s.checkId && bp.checks?.[s.checkId])) errors.push(`${where}: a ${s.move} beat needs a check question.`);
    if (s.checkId && !bp.checks?.[s.checkId]) errors.push(`${where}: its check "${s.checkId}" does not exist.`);
    if (s.exampleId && !exs.some((e) => e.id === s.exampleId)) errors.push(`${where}: its example "${s.exampleId}" does not exist.`);
    if (FACTUAL_MOVES.has(s.move)) {
      if (hasReviewerFlag(s.goal) && !(s.sources ?? []).length) stats.flagged++;
      else if (!(s.sources ?? []).length) errors.push(`${where}: this beat states facts but has no source and no "${REVIEWER_FLAG} …]" flag.`);
    }
    secs += 30 + (s.checkId ? 25 : 0);
  }
  stats.estMinutes = Math.round(secs / 60);
  if (seeds.length && Math.abs(stats.estMinutes - bp.durationMin) > bp.durationMin * 0.45) warnings.push(`The plan runs about ${stats.estMinutes} minutes for a ${bp.durationMin}-minute period.`);

  // placeholders (tier B: none allowed — a "[Reviewer: check …]" flag is the cite-or-flag marker and is fine)
  stats.placeholders = leftoverPlaceholders(bp);
  if (stats.placeholders > 0) (bp.tier === 'A' ? warnings : errors).push(`${stats.placeholders} leftover placeholder(s) in the blueprint (for example "[Reviewer: write …]", "TODO").`);

  // safety + style
  const texts = [...goals, ...(bp.recap ?? []), ...(bp.dinner ?? []), ...(bp.analogies ?? []), ...miscs.flatMap((m) => [m.wrong, m.why, m.fix]), ...exs.flatMap((e) => [e.text, e.answer ?? '', e.context]), ...seeds.map((s) => s.goal), ...Object.values(bp.checks ?? {}).flatMap((q) => [q.text, ...(q.options ?? []), q.explain ?? '', q.hint ?? ''])];
  for (const t of texts) { if (!t) continue; const r = safetyCheck(t, grade); if (!r.ok) { errors.push(`Child safety: text failed the check (${r.reason}): "${t.slice(0, 60)}".`); break; } }
  const am = texts.map((t) => americanIn(t)).find(Boolean); if (am) warnings.push(`Not Indian English: "${am}".`);
  if (seeds.some((s) => s.beat && clean(s.beat.narration).split(/\s+/).filter(Boolean).length > BEAT_WORDS_MAX)) warnings.push('A pre-built beat is longer than the maximum.');
  return { ok: errors.length === 0, errors, warnings, stats };
}

// ───────────────────────── orchestration ─────────────────────────
export interface CompleteResult { text: string; inputTokens?: number; outputTokens?: number; costInr?: number; model?: string }
/** Calls a model for one part. Must honour `timeoutMs` (reject when it is exceeded). */
export type CompleteFn = (call: { system: string; prompt: string; maxTokens: number; tier: 'strong' | 'fast'; part: BlueprintPart; attempt: number }, timeoutMs: number) => Promise<CompleteResult>;
export interface GenerateOptions { perCallMs?: number; totalMs?: number; now?: () => number }
export interface GenerateResult { blueprint: Blueprint | null; checks: BlueprintChecks; costInr: number; ms: number; calls: { part: BlueprintPart; attempt: number; ok: boolean; error?: string; ms: number }[]; error?: string }

/** Local checks on one part, so a bad part can be redone alone. Returns problems (empty = fine). */
function corePartProblems(c: CorePart): string[] {
  const out: string[] = [];
  if (c.goals.length < 3) out.push(`only ${c.goals.length} learning goals (need 3 to 5)`);
  if (c.misconceptions.length < 2) out.push(`only ${c.misconceptions.length} misconceptions (need 3 to 4)`);
  if (c.examples.length < 3) out.push(`only ${c.examples.length} examples (need 4)`);
  else if (c.examples.filter((e) => INDIAN.test(`${e.context} ${e.text}`)).length < 3) out.push('fewer than 3 examples are set in an Indian everyday context');
  const ph = leftoverPlaceholders(c); if (ph) out.push(`${ph} leftover placeholder(s) such as "[Reviewer: write …]" or "TODO"`);
  return out;
}
function seedsPartProblems(s: SeedsPart, mine: SpineItem[]): string[] {
  const out: string[] = [];
  const got = new Set(s.seeds.map((x) => x.id));
  const missing = mine.filter((m) => !got.has(m.id)).map((m) => m.id);
  if (missing.length) out.push(`missing beats: ${missing.slice(0, 6).join(', ')}`);
  for (const m of mine) if (m.checkId) { const q = s.checks[m.checkId]; const pr = questionProblems(q, `check ${m.checkId}`); if (pr.length) out.push(pr[0]); }
  const ph = leftoverPlaceholders(s); if (ph) out.push(`${ph} leftover placeholder(s)`);
  return out;
}

/**
 * Builds a blueprint with three parallel calls (core, first half of the beats, second half), each limited to `perCallMs`, the whole job to `totalMs`.
 * A part that fails to read, or comes back with leftover placeholders / missing beats / bad checks, is redone ONCE (alone, if time allows).
 * The result always carries the validation report; `blueprint` is null only when a part could not be produced at all.
 */
export async function generateBlueprint(complete: CompleteFn, p: BlueprintParams, opts: GenerateOptions = {}): Promise<GenerateResult> {
  const now = opts.now ?? (() => Date.now());
  const perCall = opts.perCallMs ?? 55_000; const total = opts.totalMs ?? 98_000;
  const t0 = now();
  const [firstSpine, secondSpine] = spineHalves(durationOf(p));
  const calls = blueprintCalls(p);
  const log: GenerateResult['calls'] = []; let cost = 0;

  const runPart = async (call: PartCall): Promise<{ core?: CorePart; seeds?: SeedsPart; error?: string }> => {
    let lastError = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      const left = total - (now() - t0);
      if (attempt === 2 && left < 20_000) break;
      const timeout = Math.max(5_000, Math.min(perCall, left - 1_500));
      const started = now();
      const prompt = attempt === 1 ? call.prompt : `${call.prompt}\n\nYour previous reply was rejected: ${lastError}. Fix exactly that. Return the complete JSON object again, with no placeholders.`;
      try {
        const res = await complete({ system: call.system, prompt, maxTokens: call.maxTokens, tier: call.tier, part: call.part, attempt }, timeout);
        cost += Number(res.costInr ?? 0);
        if (call.part === 'core') {
          const core = parseCorePart(res.text); const pr = corePartProblems(core);
          if (pr.length) { lastError = pr.join('; '); log.push({ part: call.part, attempt, ok: false, error: lastError, ms: now() - started }); if (attempt === 2) return { core }; continue; }
          log.push({ part: call.part, attempt, ok: true, ms: now() - started }); return { core };
        }
        const seeds = parseSeedsPart(res.text, p); const pr = seedsPartProblems(seeds, call.part === 'first' ? firstSpine : secondSpine);
        if (pr.length) { lastError = pr.join('; '); log.push({ part: call.part, attempt, ok: false, error: lastError, ms: now() - started }); if (attempt === 2) return { seeds }; continue; }
        log.push({ part: call.part, attempt, ok: true, ms: now() - started }); return { seeds };
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        log.push({ part: call.part, attempt, ok: false, error: lastError.slice(0, 200), ms: now() - started });
      }
    }
    return { error: lastError || 'no reply' };
  };

  const results = await Promise.all(calls.map(runPart));
  const [rc, r1, r2] = results;
  const failed = [rc.core ? '' : `core: ${rc.error ?? 'the reply was rejected'}`, r1.seeds ? '' : `first half: ${r1.error ?? 'no reply'}`, r2.seeds ? '' : `second half: ${r2.error ?? 'no reply'}`].filter(Boolean);
  // a core part that was rejected twice still arrives when it parsed (the final validation reports its problems)
  const emptyChecks: BlueprintChecks = { ok: false, errors: failed, warnings: [], stats: { seeds: 0, checks: 0, examples: 0, goals: 0, misconceptions: 0, estMinutes: 0, flagged: 0, placeholders: 0 } };
  if (failed.length) return { blueprint: null, checks: emptyChecks, costInr: cost, ms: now() - t0, calls: log, error: `Could not build the blueprint — ${failed.join(' | ')}` };
  const bp = stitchBlueprint(p, { core: rc.core!, first: r1.seeds!, second: r2.seeds! });
  return { blueprint: bp, checks: validateBlueprint(bp), costInr: Math.round(cost * 10000) / 10000, ms: now() - t0, calls: log };
}
