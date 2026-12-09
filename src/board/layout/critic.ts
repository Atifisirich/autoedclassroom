// Board critic: checks a list of board commands the way a teacher would glance at the board before class.
// Rules (error = block, warning = advice):
//   overlap        error    two things on a page cover each other (a box round its own text is fine; arrows / lines may cross)
//   out-of-bounds  error    a thing runs off the 1600 × 900 board
//   tiny-text      error    text.write / math.write below 34
//   too-many       error    more than 9 things on one page
//   dangling       error    highlight / circle / underline / erase / pointer.move aimed at something never drawn (or already erased)
//   bad-command    error    fails the board command schema / bad `at` timing
//   empty-half     warning  a finished page with ≥ 3 things whose left or right half is > 70 % empty
//   old-page       warning  a decoration aimed at something on an earlier page
import { BOARD_H, BOARD_W, BoardCommandSchema, type BoardCommand, type BoardCommandInput, type TimedCommand } from '../../shared/types';
import type { CompiledBeat, LayoutState } from '../../shared/teaching/types';
import { boxesOverlap, estimateBox, type Box } from '../layout.ts';
import type { DrawableCommand } from '../engine';
import { BOTTOM, DIVIDER_X, MAX_ITEMS, MIN_FONT, TOP, countsAsItem, inArea } from './common';

export type CritiqueRule = 'overlap' | 'out-of-bounds' | 'tiny-text' | 'too-many' | 'dangling' | 'bad-command' | 'empty-half' | 'old-page';
export interface Problem { rule: CritiqueRule; severity: 'error' | 'warning'; message: string; ids?: string[]; page: number }
export interface Critique { ok: boolean; problems: Problem[]; errors: Problem[]; warnings: Problem[]; pages: number }
export interface CritiqueOptions {
  /** The layout state before these commands (what is already on the page and which ids exist). */
  initial?: LayoutState;
  /** Ids that already exist (when no `initial` state is given). */
  knownIds?: Iterable<string>;
  /** Narration length: pins beyond it are errors. */
  narrationWords?: number;
  /** Also judge the last page for empty halves (use for a finished lesson page). */
  finalPage?: boolean;
  /** Treat warnings as errors. */
  strict?: boolean;
}

interface Live { id: string; box: Box; kind: 'text' | 'container' | 'line' | 'other'; counts: boolean }
interface PageRec { live: Live[]; reported: Set<string>; manyReported: boolean }

const EMPTY_LIMIT = 0.7;
const MIN_ITEMS_FOR_BALANCE = 3;
const TOL = 1;

function kindOf(c: BoardCommand): Live['kind'] {
  if (c.type === 'text.write' || c.type === 'math.write') return 'text';
  if (c.type === 'arrow' || c.type === 'stroke') return 'line';
  if (c.type === 'shape.draw') return c.shape === 'line' || c.shape === 'polyline' || c.shape === 'arc' ? 'line' : 'container';
  return 'other';
}
/** `a` holds `b` inside it and is clearly the bigger one (a box round its text; not two equal boxes). */
const contains = (a: Box, b: Box, tol = 3): boolean => a.x - tol <= b.x && a.y - tol <= b.y && a.x + a.w + tol >= b.x + b.w && a.y + a.h + tol >= b.y + b.h && a.w >= b.w + 6 && a.h >= b.h + 6;

/** Fraction of the content rows (11 bands from TOP to BOTTOM) that nothing occupies in the half [x0, x1). */
function emptyFraction(items: Box[], x0: number, x1: number): number {
  const bands = 11, h = (BOTTOM - TOP) / bands;
  let used = 0;
  for (let i = 0; i < bands; i++) {
    const y0 = TOP + i * h, y1 = y0 + h;
    if (items.some((b) => b.x < x1 && x0 < b.x + b.w && b.y < y1 && y0 < b.y + b.h)) used++;
  }
  return 1 - used / bands;
}

function normalise(input: TimedCommand[] | BoardCommandInput[] | CompiledBeat): { cmds: { at: number | null; cmd: BoardCommandInput }[]; beat?: CompiledBeat } {
  if (!Array.isArray(input)) return { cmds: input.commands.map((c) => ({ at: c.at, cmd: c.cmd })), beat: input };
  return { cmds: (input as unknown[]).map((c) => (c && typeof c === 'object' && 'cmd' in c ? { at: (c as TimedCommand).at, cmd: (c as TimedCommand).cmd } : { at: null, cmd: c as BoardCommandInput })) };
}

export function critiqueScene(input: TimedCommand[] | BoardCommandInput[] | CompiledBeat, opts: CritiqueOptions = {}): Critique {
  const { cmds, beat } = normalise(input);
  const problems: Problem[] = [];
  const pages: PageRec[] = [{ live: [], reported: new Set(), manyReported: false }];
  let cur = 0;
  const pageOf = new Map<string, number>();     // id → page of every live id
  const known = new Set<string>(opts.knownIds ?? []);
  const add = (rule: CritiqueRule, severity: 'error' | 'warning', message: string, ids?: string[]): void => { problems.push({ rule, severity, message, ids, page: cur }); };

  if (opts.initial) {
    cur = Math.max(0, opts.initial.page);
    while (pages.length <= cur) pages.push({ live: [], reported: new Set(), manyReported: false });
    for (const u of opts.initial.used) {
      const box = { x: u.x, y: u.y, w: u.w, h: u.h };
      pages[cur].live.push({ id: u.id, box, kind: /-box$/.test(u.id) ? 'container' : /-div/.test(u.id) || box.w === 0 ? 'line' : 'other', counts: countsAsItem(u.id, box) });
    }
    for (const [id, p] of Object.entries(opts.initial.ids ?? {})) { pageOf.set(id, p); known.add(id); }
    for (const u of opts.initial.used) pageOf.set(u.id, cur);
  }
  if (beat && !opts.initial) {
    // Without the previous state, ids that exist in the state after the beat but are not drawn by it were there before.
    const drawn = new Set(cmds.map((c) => (c.cmd as { id?: string }).id).filter((i): i is string => !!i));
    for (const id of Object.keys(beat.state.ids ?? {})) if (!drawn.has(id)) { known.add(id); pageOf.set(id, -1); }
  }

  const leavePage = (): void => {
    const rec = pages[cur];
    const items = rec.live.filter((l) => l.counts);
    if (items.length < MIN_ITEMS_FOR_BALANCE) return;
    const boxes = items.map((l) => l.box).filter(inArea);
    for (const [name, x0, x1] of [['left', 0, DIVIDER_X], ['right', DIVIDER_X, BOARD_W]] as const) {
      const e = emptyFraction(boxes, x0, x1);
      if (e > EMPTY_LIMIT) add('empty-half', 'warning', `the ${name} half of the board is ${Math.round(e * 100)}% empty`, undefined);
    }
  };

  const addLive = (l: Live): void => {
    const rec = pages[cur];
    // an id used again replaces the earlier thing (that is what the board does)
    rec.live = rec.live.filter((o) => o.id !== l.id);
    for (const o of rec.live) {
      if (o.kind === 'line' || l.kind === 'line') continue;
      if (!(o.box.w > 0 && o.box.h > 0 && l.box.w > 0 && l.box.h > 0)) continue;
      if (!boxesOverlap(o.box, l.box, 2)) continue;
      if ((o.kind === 'container' && contains(o.box, l.box)) || (l.kind === 'container' && contains(l.box, o.box))) continue;
      const key = `${o.id}|${l.id}`;
      if (!rec.reported.has(key)) { rec.reported.add(key); add('overlap', 'error', `"${l.id}" overlaps "${o.id}"`, [o.id, l.id]); }
    }
    rec.live.push(l);
    pageOf.set(l.id, cur);
    known.add(l.id);
    if (!rec.manyReported && rec.live.filter((x) => x.counts).length > MAX_ITEMS) {
      rec.manyReported = true;
      add('too-many', 'error', `more than ${MAX_ITEMS} things on one page`);
    }
  };
  const removeId = (id: string): void => {
    for (const rec of pages) rec.live = rec.live.filter((l) => l.id !== id);
    pageOf.delete(id); known.delete(id);
  };
  const newPage = (): void => { leavePage(); pages.push({ live: [], reported: new Set(), manyReported: false }); cur = pages.length - 1; };

  cmds.forEach(({ at, cmd }, i) => {
    const where = `command ${i}`;
    if (at !== null) {
      if (!Number.isInteger(at) || at < 0 || (opts.narrationWords !== undefined && at > opts.narrationWords)) add('bad-command', 'error', `${where}: timing ${at} is not a word of the narration`);
    }
    const parsed = BoardCommandSchema.safeParse(cmd);
    if (!parsed.success) { add('bad-command', 'error', `${where}: not a valid board command`); return; }
    const c = parsed.data;
    switch (c.type) {
      case 'page.new': newPage(); return;
      case 'page.goto': if (c.page < pages.length) cur = c.page; return;
      case 'zoom': return;
      case 'clear': for (const l of pages[cur].live) { pageOf.delete(l.id); known.delete(l.id); } pages[cur].live = []; return;
      case 'erase': if (!known.has(c.target) && !pageOf.has(c.target)) add('dangling', 'error', `erase targets "${c.target}", which is not on the board`, [c.target]); else removeId(c.target); return;
      case 'highlight': case 'circle': case 'underline': case 'pointer.move': {
        const t = c.target;
        if (t === undefined) return;
        if (!known.has(t)) { add('dangling', 'error', `${c.type} targets "${t}", which is not on the board`, [t]); return; }
        const p = pageOf.get(t);
        if (p !== undefined && p !== cur && p >= 0) add('old-page', 'warning', `${c.type} targets "${t}" on an earlier page`, [t]);
        return;
      }
      case 'recap.build': {
        newPage();
        pages[cur].live.push({ id: (c as { id?: string }).id ?? 'recap', box: { x: 60, y: 40, w: BOARD_W - 120, h: BOARD_H - 100 }, kind: 'other', counts: false });
        return;
      }
      default:
    }
    const d = c as DrawableCommand;
    const id = (d as { id?: string }).id ?? `#${i}`;
    if ((d.type === 'text.write' || d.type === 'math.write') && d.size < MIN_FONT) add('tiny-text', 'error', `"${id}" is written at size ${d.size} (minimum ${MIN_FONT})`, [id]);
    const box = estimateBox(d);
    if (box.x < -TOL || box.y < -TOL || box.x + box.w > BOARD_W + TOL || box.y + box.h > BOARD_H + TOL) add('out-of-bounds', 'error', `"${id}" runs off the board`, [id]);
    addLive({ id, box, kind: kindOf(c), counts: countsAsItem((d as { id?: string }).id, box) });
  });

  if (opts.finalPage) leavePage();
  const eff = (p: Problem): Problem => (opts.strict && p.severity === 'warning' ? { ...p, severity: 'error' } : p);
  const all = problems.map(eff);
  const errors = all.filter((p) => p.severity === 'error');
  return { ok: errors.length === 0, problems: all, errors, warnings: all.filter((p) => p.severity === 'warning'), pages: pages.length };
}
