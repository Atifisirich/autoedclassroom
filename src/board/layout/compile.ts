// Board layout engine: turns semantic board ops (title / line / figure / callout …, no coordinates) into positioned
// board commands. Rules: zones (see common.ts), reading order top to bottom, role-based font sizes (never below 34),
// no overlap (every box comes from the same `estimateBox` the renderer and the critic use), automatic new page when full,
// auto ids so later highlight / point / erase can find things, unknown targets dropped with a warning (never thrown).
import type { BoardCommandInput, TimedCommand } from '../../shared/types';
import type { BoardOp, Colour, CompiledBeat, FigureKind, LayoutState, PinnedOp, Tone } from '../../shared/teaching/types';
import { LINE_HEIGHT, wrapText, charWidth, type Box } from '../layout.ts';
import {
  BOTTOM, DIVIDER_X, GAP, MAX_ITEMS, MIN_FONT, PAGE_RIGHT, PARK_Y, SOFAR_Y, STRIP_Y, TOP, ZONES,
  clampInt, clean, cloneState, countsAsItem, inArea, inParking, inStrip, isDrawableType, measure, shiftCommand, type Zone,
} from './common';

// ───────────── items: one or more commands laid out relative to the item's own top-left corner ─────────────
interface Part { cmd: BoardCommandInput; box: Box }
interface Item { parts: Part[]; w: number; h: number; primary: string }

/** Measures `proto` and moves it so that its box starts at (dx, dy) in item coordinates. null when invalid. */
function mkPart(proto: BoardCommandInput, dx = 0, dy = 0): Part | null {
  const m = measure(proto);
  if (!m) return null;
  const sx = Math.round(dx - m.box.x), sy = Math.round(dy - m.box.y);
  return { cmd: shiftCommand(proto, sx, sy), box: { x: m.box.x + sx, y: m.box.y + sy, w: m.box.w, h: m.box.h } };
}
/** Measures `proto` where it already is (item coordinates). null when invalid. */
function mkHere(proto: BoardCommandInput): Part | null {
  const m = measure(proto);
  return m ? { cmd: proto, box: m.box } : null;
}
function mkItem(primary: string, parts: (Part | null)[]): Item | null {
  if (parts.some((p) => !p)) return null;
  const ps = parts as Part[];
  if (!ps.length) return null;
  return { parts: ps, primary, w: Math.max(...ps.map((p) => p.box.x + p.box.w)), h: Math.max(8, ...ps.map((p) => p.box.y + p.box.h)) };
}
const idOf = (c: BoardCommandInput): string => String((c as { id?: string }).id ?? '');

/** Splits words that are longer than a line so that wrapping can never overflow a zone. */
function breakLong(text: string, size: number, width: number): string {
  const maxChars = Math.max(4, Math.floor(width / (size * charWidth('handwriting'))));
  return text.split('\n').map((line) => line.split(' ').map((w) => (w.length > maxChars ? (w.match(new RegExp(`.{1,${maxChars}}`, 'g')) ?? [w]).join(' ') : w)).join(' ')).join('\n');
}
function sizesFrom(pref: number, min: number): number[] {
  const out: number[] = [];
  for (let s = Math.max(pref, min); s > min; s -= 4) out.push(s);
  out.push(min);
  return out;
}

function textPart(id: string, content: string, size: number, colour: Colour | undefined, width: number, dx = 0, dy = 0): Part | null {
  return mkPart({ type: 'text.write', id, content: breakLong(content, size, width), at: [0, 0], size, style: 'handwriting', colour, width: Math.round(width) }, dx, dy);
}
/** Writes `content` at the largest size (≤ pref, ≥ min) that fits `w` × `maxH`; truncates with "…" as a last resort. */
function fitText(id: string, content: string, pref: number, w: number, maxH: number, colour: Colour | undefined, min = MIN_FONT, dx = 0, dy = 0): { part: Part; truncated: boolean } | null {
  for (const s of sizesFrom(pref, min)) {
    const p = textPart(id, content, s, colour, w, dx, dy);
    if (p && p.box.h <= maxH && p.box.w <= w + 0.5) return { part: p, truncated: false };
  }
  const lines = wrapText(breakLong(content, min, w), min, 'handwriting', w);
  const maxLines = Math.max(1, Math.floor(maxH / (min * LINE_HEIGHT)));
  const kept = lines.slice(0, maxLines);
  const last = kept[kept.length - 1] ?? '';
  kept[kept.length - 1] = last.length > 3 ? `${last.slice(0, -2).trimEnd()}…` : `${last}…`;
  const p = textPart(id, kept.join('\n'), min, colour, w, dx, dy);
  return p && p.box.h <= maxH && p.box.w <= w + 0.5 ? { part: p, truncated: true } : null;
}

const LINE_STYLE: Record<'rule' | 'step' | 'note' | 'label', { size: number; colour: Colour }> = {
  rule: { size: 52, colour: 'blue' }, step: { size: 46, colour: 'ink' }, note: { size: 38, colour: 'grey' }, label: { size: 40, colour: 'purple' },
};
const TONE: Record<Tone, { colour: Colour; prefix: string }> = {
  key: { colour: 'blue', prefix: 'Remember: ' }, warn: { colour: 'red', prefix: 'Careful: ' }, tip: { colour: 'green', prefix: 'Tip: ' },
};
const FIG_CMD: Partial<Record<FigureKind, string>> = {
  diagram: 'diagram.insert', shape: 'shape.draw', graph: 'graph.plot', geometry: 'geometry.construct', numberline: 'numberline',
  table: 'table.draw', venn: 'venn', timeline: 'timeline', sim: 'sim.start', image: 'image.insert',
};
const FIG_SIZE: Partial<Record<FigureKind, [number, number]>> = {
  diagram: [640, 420], graph: [640, 420], geometry: [640, 420], sim: [640, 420], venn: [640, 400], image: [400, 300],
};
const FIG_MAX_H = 450;
const BAR_COLOURS: Colour[] = ['blue', 'orange', 'green', 'purple', 'red'];

const posNum = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
function readSize(v: unknown): [number, number] | null {
  return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0) ? [v[0] as number, v[1] as number] : null;
}
function readPoints(v: unknown): [number, number][] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const out: [number, number][] = [];
  for (const p of v) { if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Number.isFinite(n))) return null; out.push([p[0] as number, p[1] as number]); }
  return out;
}

/** The natural width of a figure (decides which zone it prefers). */
function naturalWidth(kind: FigureKind, spec: Record<string, unknown>): number {
  switch (kind) {
    case 'numberline': return Math.min(1000, posNum(spec.width, 1000)) + 48;
    case 'timeline': return posNum(spec.width, 1200);
    case 'table': {
      const rows = Array.isArray(spec.rows) ? (spec.rows as unknown[]) : [];
      const cols = Math.max(1, ...rows.map((r) => (Array.isArray(r) ? r.length : 0)));
      return cols * posNum(spec.colWidth, 200);
    }
    case 'bars': return 640;
    case 'shape': {
      const pts = readPoints(spec.points);
      return pts ? Math.max(40, Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))) : 400;
    }
    default: return (readSize(spec.size) ?? FIG_SIZE[kind] ?? [640, 420])[0];
  }
}

/** Builds the parts of a figure (plus caption) for zone `z`; null when the spec is invalid or cannot fit the zone. */
function figureItem(kind: FigureKind, spec: Record<string, unknown>, caption: string, id: string, z: Zone): Item | null {
  const sp: Record<string, unknown> = { ...spec };
  delete sp.type; delete sp.at; delete sp.id;
  let main: Part | null = null;
  const extra: Part[] = [];
  const maxH = FIG_MAX_H;
  if (kind === 'bars') {
    const values = (Array.isArray(sp.values) ? sp.values : []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0).slice(0, 8);
    if (!values.length) return null;
    const labels = Array.isArray(sp.labels) ? (sp.labels as unknown[]).map((l) => clean(l)) : [];
    const W = Math.min(z.w, 640), H = 380, top = Math.max(...values, 1);
    main = mkPart({ type: 'shape.draw', id, shape: 'rect', points: [[0, 0], [W, H]], colour: 'grey', dashed: true });
    const slot = (W - 40) / values.length, bw = Math.min(90, slot * 0.6);
    values.forEach((v, i) => {
      const x0 = 20 + i * slot + (slot - bw) / 2, hh = Math.max(40, Math.round((v / top) * (H - 90)));
      const c = BAR_COLOURS[i % BAR_COLOURS.length];
      const p = mkHere({ type: 'shape.draw', id: `${id}.b${i + 1}`, shape: 'rect', points: [[Math.round(x0), H - 30 - hh], [Math.round(x0 + bw), H - 30]], colour: c, fill: c, label: labels[i] || String(v) });
      if (p) extra.push(p);
    });
  } else if (kind === 'shape') {
    const pts = readPoints(sp.points);
    if (!pts) return null;
    const probe = mkPart({ ...sp, type: 'shape.draw', id, points: pts } as BoardCommandInput);
    if (!probe) return null;
    const s = Math.min(1, z.w / Math.max(1, probe.box.w), maxH / Math.max(1, probe.box.h));
    main = mkPart({ ...sp, type: 'shape.draw', id, points: pts.map((p) => [p[0] * s, p[1] * s]) } as BoardCommandInput);
  } else if (kind === 'numberline') {
    const width = Math.min(posNum(sp.width, 1000), z.w - 48);
    if (width < 240) return null;
    delete sp.size;
    main = mkPart({ ...sp, type: 'numberline', id, at: [0, 0], width: Math.floor(width) } as BoardCommandInput);
  } else if (kind === 'timeline') {
    const width = Math.min(posNum(sp.width, 1200), z.w);
    if (width < 360) return null;
    delete sp.size;
    main = mkPart({ ...sp, type: 'timeline', id, at: [0, 0], width: Math.floor(width) } as BoardCommandInput);
  } else if (kind === 'table') {
    const rows = sp.rows;
    if (!Array.isArray(rows) || !rows.length || !rows.every((r) => Array.isArray(r))) return null;
    const cols = Math.max(1, ...rows.map((r) => (r as unknown[]).length));
    const colWidth = Math.floor(Math.min(posNum(sp.colWidth, 200), z.w / cols));
    if (colWidth < 110) return null;
    delete sp.size;
    main = mkPart({ ...sp, type: 'table.draw', id, at: [0, 0], colWidth } as BoardCommandInput);
  } else {
    const type = FIG_CMD[kind];
    const dflt = FIG_SIZE[kind];
    if (!type || !dflt) return null;
    const [w0, h0] = readSize(sp.size) ?? dflt;
    const hasSliders = kind === 'graph' && Array.isArray(sp.sliders) && sp.sliders.length > 0;
    const s = Math.min(1, z.w / w0, (maxH - (hasSliders ? 64 : 0)) / h0);
    main = mkPart({ ...sp, type, id, at: [0, 0], size: [Math.floor(w0 * s), Math.floor(h0 * s)] } as BoardCommandInput);
  }
  if (!main || main.box.w > z.w + 0.5 || main.box.h > BOTTOM - TOP) return null;
  const parts: (Part | null)[] = [main, ...extra];
  const cap = clean(caption);
  if (cap && kind !== 'image') {
    const f = fitText(`${id}-cap`, cap, 36, Math.min(z.w, Math.max(main.box.w, 300)), 100, 'grey', MIN_FONT, 0, main.box.h + 8);
    if (f) parts.push(mkPart(f.part.cmd, Math.max(0, (main.box.w - f.part.box.w) / 2), main.box.h + 8));
  }
  return mkItem(id, parts);
}

interface Hold { at: number; ms: number }

class Compiler {
  readonly st: LayoutState;
  readonly out: TimedCommand[] = [];
  readonly warnings: string[] = [];
  private readonly holds = new Map<number, number>();
  private readonly placedAt = new Map<string, number>();
  private lastPointer: { at: number; target: string } | null = null;
  constructor(state: LayoutState, private readonly N: number) { this.st = cloneState(state); }

  // ── plumbing ──
  private warn(msg: string): void { this.warnings.push(msg); }
  private emit(at: number, cmd: BoardCommandInput): void { this.out.push({ at, cmd }); }
  private hold(at: number, ms: number): void { const a = Math.min(this.N, Math.max(0, at)); this.holds.set(a, Math.max(this.holds.get(a) ?? 0, ms)); }
  holdList(): Hold[] { return [...this.holds.entries()].map(([at, ms]) => ({ at, ms })).sort((a, b) => a.at - b.at); }
  private itemCount(): number { return this.st.used.filter((u) => countsAsItem(u.id, u)).length; }
  private areaHasContent(): boolean { return this.st.used.some((u) => inArea(u)); }
  private cursorFor(x0: number, x1: number): number {
    let y = TOP;
    for (const u of this.st.used) if (inArea(u) && u.x < x1 && x0 < u.x + u.w) y = Math.max(y, u.y + u.h + GAP);
    return y;
  }
  private nextId(prefix: string): string {
    let id: string;
    do { this.st.seq = (this.st.seq ?? 0) + 1; id = `${prefix}${this.st.seq}`; } while (this.st.ids![id] !== undefined);
    return id;
  }
  /** Forgets an id (and the things drawn with it), emitting `erase` for each. */
  private rub(at: number, id: string): void {
    const ids = [...(this.st.groups![id] ?? []), id];
    for (const i of ids) this.emit(at, { type: 'erase', target: i });
    this.forget(id);
  }
  private forget(id: string): void {
    const ids = new Set([...(this.st.groups![id] ?? []), id]);
    this.st.used = this.st.used.filter((u) => !ids.has(u.id));
    for (const i of ids) delete this.st.ids![i];
    delete this.st.groups![id];
  }
  /** The id to use: the given one (rubbing out an older thing that has it) or a generated one. */
  private claim(at: number, id: string | undefined, prefix: string): string {
    const want = typeof id === 'string' ? id.trim() : '';
    if (!want) return this.nextId(prefix);
    if (this.st.ids![want] !== undefined || this.st.used.some((u) => u.id === want)) this.rub(at, want);
    return want;
  }
  private put(at: number, cmd: BoardCommandInput, box: Box): void {
    const id = idOf(cmd);
    this.emit(at, cmd);
    this.st.used.push({ id, x: box.x, y: box.y, w: box.w, h: box.h });
    this.st.ids![id] = this.st.page;
  }
  private commit(at: number, item: Item, x: number, y: number): void {
    const X = Math.round(x), Y = Math.round(y);
    const companions: string[] = [];
    for (const p of item.parts) {
      const cmd = shiftCommand(p.cmd, X, Y);
      this.put(at, cmd, { x: p.box.x + X, y: p.box.y + Y, w: p.box.w, h: p.box.h });
      if (idOf(cmd) !== item.primary) companions.push(idOf(cmd));
    }
    if (companions.length) this.st.groups![item.primary] = companions;
    this.placedAt.set(item.primary, at);
  }

  /** Puts an item in the first zone with room; starts a new page (once) when the page is full. */
  private place(at: number, zones: () => Zone[], build: (z: Zone) => Item | null, what: string): boolean {
    for (let attempt = 0; attempt < 2; attempt++) {
      let built = false;
      const roomForMore = this.itemCount() < MAX_ITEMS;
      if (roomForMore) {
        for (const z of zones()) {
          const item = build(z);
          if (!item) continue;
          built = true;
          const y = this.cursorFor(z.x, z.x + z.w);
          if (y + item.h <= BOTTOM + 0.5 && z.x + item.w <= PAGE_RIGHT + 0.5) {
            this.commit(at, item, z.name === 'full' ? z.x + Math.max(0, Math.floor((z.w - item.w) / 2)) : z.x, y);
            return true;
          }
        }
      }
      if (attempt === 0 && this.areaHasContent() && (built || !roomForMore)) this.breakPage(at, true);
      else break;
    }
    this.warn(`${what} could not be placed on the board and was dropped`);
    return false;
  }

  // ── zones ──
  private textZones(role?: string): Zone[] {
    if (!this.st.split) return [ZONES.main, ZONES.fig];
    const l = ZONES.left, r = ZONES.right;
    if (role === 'rule' || role === 'label' || role === 'note') return [l, r];
    if (role === 'step') return [r, l];
    return this.cursorFor(l.x, l.x + l.w) <= this.cursorFor(r.x, r.x + r.w) ? [l, r] : [r, l];
  }
  private figureZones(natW: number): Zone[] {
    if (this.st.split) return [ZONES.right, ZONES.left];
    if (natW <= ZONES.fig.w) return [ZONES.fig, ZONES.main];
    if (natW <= ZONES.main.w) return [ZONES.main, ZONES.full];
    return [ZONES.full, ZONES.main];
  }

  // ── pages ──
  private breakPage(at: number, auto: boolean, title?: string): void {
    const st = this.st;
    const prevTitle = st.pageTitle, wasSplit = st.split, labels = st.splitLabels;
    this.emit(at, auto ? (prevTitle ? { type: 'page.new', title: `${prevTitle} (contd.)` } : { type: 'page.new' }) : (title ? { type: 'page.new', title } : { type: 'page.new' }));
    st.page += 1; st.used = []; st.cursorY = TOP; st.split = false; st.splitLabels = undefined;
    st.pageTitle = auto ? prevTitle : title;
    this.lastPointer = null;
    if (auto && prevTitle) {
      const f = fitText(`sofar${st.page}`, `So far: ${prevTitle.length > 60 ? `${prevTitle.slice(0, 58)}…` : prevTitle}`, 36, 1480, 60, 'grey');
      if (f) this.put(at, shiftCommand(f.part.cmd, 60, SOFAR_Y), { x: f.part.box.x + 60, y: f.part.box.y + SOFAR_Y, w: f.part.box.w, h: f.part.box.h });
    }
    if (auto && wasSplit) { st.split = true; st.splitLabels = labels; this.drawSplit(at, labels ?? {}); }
    const parked = st.parked ?? [];
    st.parked = [];
    for (const t of parked) this.parkingAdd(at, t);
  }
  private drawSplit(at: number, labels: { left?: string; right?: string }): void {
    const st = this.st;
    this.put(at, { type: 'shape.draw', id: `split-div${st.page}`, shape: 'line', points: [[DIVIDER_X, TOP], [DIVIDER_X, BOTTOM]], colour: 'grey', dashed: true }, { x: DIVIDER_X, y: TOP, w: 0, h: BOTTOM - TOP });
    const draw = (text: string | undefined, z: Zone, colour: Colour, tag: string): void => {
      const t = clean(text);
      if (!t) return;
      const f = fitText(`split-${tag}${st.page}`, t, 46, z.w, 130, colour);
      if (f) this.put(at, shiftCommand(f.part.cmd, z.x, TOP), { x: f.part.box.x + z.x, y: f.part.box.y + TOP, w: f.part.box.w, h: f.part.box.h });
    };
    draw(labels.left, ZONES.left, 'blue', 'l');
    draw(labels.right, ZONES.right, 'orange', 'r');
  }

  // ── ops ──
  private opTitle(at: number, op: Extract<BoardOp, { op: 'title' }>): void {
    const text = clean(op.text);
    if (!text) { this.warn('title: empty text (dropped)'); return; }
    const id = this.claim(at, op.id, 't');
    this.stripOrHeading(at, id, text);
  }
  private stripOrHeading(at: number, id: string, text: string): void {
    const st = this.st;
    const stripFree = !st.used.some((u) => inStrip(u));
    if (stripFree && !this.areaHasContent() && !st.split) {
      const f = fitText(id, text, 64, 1480, 108, 'ink');
      if (f) {
        const p = f.part;
        this.commit(at, { parts: [p], w: p.box.w, h: p.box.h, primary: id }, 60, STRIP_Y);
        st.pageTitle = st.pageTitle ?? text;
        return;
      }
    }
    if (this.place(at, () => this.textZones('rule'), (z) => { const f = fitText(id, text, 54, z.w, BOTTOM - TOP, 'blue'); return f ? mkItem(id, [f.part]) : null; }, `title "${text.slice(0, 24)}"`)) st.pageTitle = st.pageTitle ?? text;
  }
  private opLine(at: number, op: Extract<BoardOp, { op: 'line' }>): void {
    const text = clean(op.text);
    if (!text) { this.warn('line: empty text (dropped)'); return; }
    const style = LINE_STYLE[op.role ?? 'step'] ?? LINE_STYLE.step;
    const colour = op.colour ?? style.colour;
    const id = this.claim(at, op.id, 'l');
    const ok = this.place(at, () => this.textZones(op.role), (z) => {
      const f = fitText(id, text, style.size, z.w, BOTTOM - TOP, colour);
      if (f?.truncated) this.warn(`line "${text.slice(0, 24)}" was too long for one page and was shortened`);
      return f ? mkItem(id, [f.part]) : null;
    }, `line "${text.slice(0, 24)}"`);
    if (ok && op.role === 'rule' && !this.st.pageTitle) this.st.pageTitle = text.length > 50 ? `${text.slice(0, 48)}…` : text;
  }
  private opMath(at: number, op: Extract<BoardOp, { op: 'math' }>): void {
    const steps = (Array.isArray(op.steps) ? op.steps : []).map((s) => ({ latex: clean(s?.latex), reason: clean(s?.reason) })).filter((s) => s.latex).slice(0, 8)
      .map((s) => (s.reason ? { latex: s.latex, reason: s.reason } : { latex: s.latex }));
    const latex = clean(op.latex);
    if (!steps.length && !latex) { this.warn('math: no latex or steps (dropped)'); return; }
    const id = this.claim(at, op.id, 'm');
    const build = (z: Zone): Item | null => {
      for (let s = steps.length ? 40 : 44; s >= MIN_FONT; s -= 2) {
        let use = steps;
        for (;;) {
          const p = mkPart({ type: 'math.write', id, ...(steps.length ? { steps: use } : { latex }), at: [0, 0], size: s, colour: op.colour } as BoardCommandInput);
          if (!p) return null;
          if (p.box.w <= z.w + 0.5 && p.box.h <= BOTTOM - TOP) return mkItem(id, [p]);
          if (p.box.w <= z.w + 0.5 && use.length > 1) { use = use.slice(0, use.length - 1); continue; }   // too tall: show fewer steps
          break;
        }
      }
      return null;
    };
    this.place(at, () => (this.st.split ? this.textZones('step') : [ZONES.main, ZONES.fig, ZONES.full]), build, 'math');
  }
  private opFigure(at: number, op: Extract<BoardOp, { op: 'figure' }>): void {
    const spec = op.spec && typeof op.spec === 'object' ? op.spec : {};
    const id = this.claim(at, op.id, 'f');
    const natW = naturalWidth(op.kind, spec);
    const full = op.kind === 'image' && clean(op.caption) && spec.caption === undefined ? { ...spec, caption: clean(op.caption) } : spec;
    const ok = this.place(at, () => this.figureZones(natW), (z) => figureItem(op.kind, full, op.caption ?? '', id, z), `figure "${op.kind}"`);
    if (ok) this.hold(at + 4, 1200);   // let the class look at a new picture
  }
  private opCallout(at: number, op: Extract<BoardOp, { op: 'callout' }>): void {
    const text0 = clean(op.text);
    if (!text0) { this.warn('callout: empty text (dropped)'); return; }
    const tone = TONE[op.tone] ?? TONE.key;
    const text = text0.toLowerCase().startsWith(tone.prefix.trim().toLowerCase()) ? text0 : `${tone.prefix}${text0}`;
    const id = this.claim(at, op.id, 'c');
    const ok = this.place(at, () => (this.st.split ? this.textZones('step') : [ZONES.main, ZONES.fig]), (z) => {
      const f = fitText(id, text, 40, z.w - 48, BOTTOM - TOP - 36, tone.colour, MIN_FONT, 24, 18);
      if (!f) return null;
      const bw = Math.max(280, Math.min(z.w, Math.ceil(f.part.box.w + 48))), bh = Math.ceil(f.part.box.h + 36);
      const box = mkPart({ type: 'shape.draw', id: `${id}-box`, shape: 'rect', points: [[0, 0], [bw, bh]], colour: tone.colour, fill: tone.colour });
      return mkItem(id, [box, f.part]);   // the text carries the id (targets); the box is its companion
    }, 'callout');
    if (ok) this.hold(at + 3, op.tone === 'warn' ? 900 : 700);
  }
  private opRecap(at: number, op: Extract<BoardOp, { op: 'recap' }>): void {
    const points = (Array.isArray(op.points) ? op.points : []).map(clean).filter(Boolean).slice(0, 6);
    if (!points.length) { this.warn('recap: no points (dropped)'); return; }
    const id = this.claim(at, undefined, 'r');
    this.place(at, () => (this.st.split ? this.textZones('rule') : [ZONES.full, ZONES.main]), (z) => {
      for (let n = points.length; n >= 1; n--) {
        const head = fitText(`${id}-cap`, 'Recap', 46, z.w - 48, 80, 'orange', MIN_FONT, 24, 16);
        const body = head && fitText(id, points.slice(0, n).map((p) => `• ${p}`).join('\n'), 40, z.w - 48, BOTTOM - TOP - 140, 'ink', MIN_FONT, 24, 16 + head.part.box.h + 6);
        if (!head || !body || body.truncated) continue;
        const bw = z.name === 'full' ? z.w : Math.min(z.w, Math.ceil(Math.max(head.part.box.w, body.part.box.w) + 48));
        const bh = Math.ceil(body.part.box.y + body.part.box.h + 18);
        const box = mkPart({ type: 'shape.draw', id: `${id}-box`, shape: 'rect', points: [[0, 0], [bw, bh]], colour: 'orange', fill: 'orange' });
        return mkItem(id, [box, head.part, body.part]);
      }
      return null;
    }, 'recap');
  }
  private parkingAdd(at: number, text: string): void {
    const st = this.st;
    const strip = st.used.filter((u) => inParking(u));
    const labelId = `park-label${st.page}`;
    let right = 60;
    if (!strip.some((u) => u.id === labelId)) {
      const f = fitText(labelId, 'Parked:', 34, 300, 60, 'grey');
      if (f) { this.put(at, shiftCommand(f.part.cmd, 60, PARK_Y), { x: f.part.box.x + 60, y: f.part.box.y + PARK_Y, w: f.part.box.w, h: f.part.box.h }); right = 60 + f.part.box.w; }
    } else right = Math.max(...strip.map((u) => u.x + u.w));
    let x = right + 36;
    const label = `? ${text}`;
    const need = Math.min(label.length, 18) * 34 * charWidth('handwriting');
    if (PAGE_RIGHT - x < need) {
      // The strip is full: rub out the older questions (keeping the label) and start again.
      for (const u of st.used.filter((q) => inParking(q) && q.id !== labelId)) { this.emit(at, { type: 'erase', target: u.id }); delete st.ids![u.id]; }
      st.used = st.used.filter((q) => !inParking(q) || q.id === labelId);
      const lab = st.used.find((q) => q.id === labelId);
      x = (lab ? lab.x + lab.w : 60) + 36;
      st.parked = [];
      this.warn('parking lot full: older questions were rubbed out');
    }
    const maxChars = Math.max(6, Math.floor((PAGE_RIGHT - x) / (34 * charWidth('handwriting'))));
    const shown = label.length > maxChars ? `${label.slice(0, maxChars - 1).trimEnd()}…` : label;
    const id = this.nextId('park');
    const p = textPart(id, shown, 34, 'purple', PAGE_RIGHT - x);
    if (!p) return;
    this.put(at, shiftCommand(p.cmd, Math.round(x), PARK_Y), { x: p.box.x + Math.round(x), y: p.box.y + PARK_Y, w: p.box.w, h: p.box.h });
    st.parked = [...(st.parked ?? []), text].slice(-6);
  }
  private opSplit(at: number, op: Extract<BoardOp, { op: 'split' }>): void {
    const st = this.st;
    if (st.split) { this.warn('split: the board is already split (ignored)'); return; }
    if (this.areaHasContent()) this.breakPage(at, true);
    st.split = true;
    st.splitLabels = { left: clean(op.left) || undefined, right: clean(op.right) || undefined };
    this.drawSplit(at, st.splitLabels);
  }
  private opPage(at: number, op: Extract<BoardOp, { op: 'page' }>): void {
    const title = clean(op.title);
    if (this.st.used.length > 0) this.breakPage(at, false, title || undefined);
    else { this.st.split = false; this.st.splitLabels = undefined; this.st.pageTitle = title || undefined; }
    if (title) this.stripOrHeading(at, this.claim(at, undefined, 't'), title);
  }

  /** A target the board knows on the current page, or null (with a warning). */
  private target(what: string, t: unknown, anyPage = false): string | null {
    const id = typeof t === 'string' ? t.trim() : '';
    const page = id ? this.st.ids![id] : undefined;
    if (page === undefined) { this.warn(`${what}: unknown target "${id}" (dropped)`); return null; }
    if (!anyPage && page !== this.st.page) { this.warn(`${what}: target "${id}" is on an earlier page (dropped)`); return null; }
    return id;
  }
  private pointAt(at: number, target: string): void {
    if (this.lastPointer && this.lastPointer.at === at && this.lastPointer.target === target) return;
    this.emit(at, { type: 'pointer.move', target });
    this.lastPointer = { at, target };
  }
  private opDecorate(at: number, kind: 'highlight' | 'circle' | 'underline', targetIn: unknown, colour: Colour | undefined): void {
    const t = this.target(kind, targetIn);
    if (!t) return;
    this.pointAt(at, t);
    this.emit(at, colour ? { type: kind, target: t, colour } : { type: kind, target: t });
    if (kind === 'circle') this.hold(at + 2, 500);
  }
  private opErase(at: number, targetIn: unknown): void {
    const t = this.target('erase', targetIn, true);
    if (!t) return;
    this.rub(at, t);
  }
  private opRaw(at: number, cmd: BoardCommandInput): void {
    const st = this.st;
    const type = (cmd as { type?: string } | null)?.type;
    if (typeof type !== 'string') { this.warn('raw: not a board command (dropped)'); return; }
    switch (type) {
      case 'page.new': this.breakPage(at, false, clean((cmd as { title?: string }).title) || undefined); return;
      case 'page.goto': this.warn('raw page.goto is not supported by the layout engine (dropped); use a page op'); return;
      case 'clear': {
        this.emit(at, cmd);
        for (const u of st.used) delete st.ids![u.id];
        st.used = []; st.groups = {}; st.split = false; st.splitLabels = undefined; this.lastPointer = null;
        return;
      }
      case 'zoom': this.emit(at, cmd); return;
      case 'pointer.move': {
        const c = cmd as { target?: string; at?: unknown; hide?: boolean };
        if (c.target !== undefined && !this.target('pointer.move', c.target)) return;
        this.emit(at, cmd); return;
      }
      case 'highlight': case 'circle': case 'underline': this.opDecorate(at, type, (cmd as { target?: string }).target, (cmd as { colour?: Colour }).colour); return;
      case 'erase': this.opErase(at, (cmd as { target?: string }).target); return;
      case 'recap.build': {
        this.emit(at, cmd);
        st.page += 1; st.used = [{ id: 'recap-page', x: 60, y: 40, w: 1480, h: 800 }]; st.split = false; st.splitLabels = undefined; st.pageTitle = 'Recap';
        return;
      }
      default:
    }
    if (!isDrawableType(type)) { this.warn(`raw: unsupported command "${type}" (dropped)`); return; }
    const m = measure(cmd);
    if (!m) { this.warn(`raw: invalid ${type} command (dropped)`); return; }
    const given = (cmd as { id?: string }).id;
    const id = this.claim(at, given, 'x');
    const placed = { ...(cmd as object), id } as BoardCommandInput;
    this.put(at, placed, m.box);
    this.placedAt.set(id, at);
  }

  run(ops: PinnedOp[]): void {
    const N = this.N;
    type Row = { at: number; op: BoardOp; i: number; key: number };
    const rows: Row[] = [];
    (Array.isArray(ops) ? ops : []).forEach((p, i) => {
      if (!p || typeof p !== 'object' || !p.op || typeof p.op !== 'object' || typeof (p.op as { op?: unknown }).op !== 'string') { this.warn(`op ${i}: not a board op (dropped)`); return; }
      rows.push({ at: clampInt(p.at, 0, N), op: p.op, i, key: i });
    });
    rows.sort((a, b) => a.at - b.at || a.key - b.key);
    // Something pointed at / circled / erased before it is drawn in this beat: move the gesture to the moment it is drawn.
    const defined = new Map<string, Row>();
    for (const r of rows) {
      const id = definedId(r.op);
      if (id && !defined.has(id)) defined.set(id, r);
    }
    for (const r of rows) {
      const t = targetOf(r.op);
      const d = t ? defined.get(t) : undefined;
      if (d && d !== r && this.st.ids![t as string] === undefined && (d.at > r.at || (d.at === r.at && d.i > r.i))) { r.at = d.at; r.key = d.i + 0.5 + r.i / 1e6; }
    }
    rows.sort((a, b) => a.at - b.at || a.key - b.key);
    for (const r of rows) {
      try { this.apply(r.at, r.op); } catch (e) { this.warn(`${(r.op as { op: string }).op}: could not be laid out (${e instanceof Error ? e.message : 'error'}) (dropped)`); }
    }
    // keep the contract's cursor up to date: the next free y of the main column
    this.st.cursorY = this.st.split ? this.cursorFor(ZONES.left.x, ZONES.left.x + ZONES.left.w) : this.cursorFor(ZONES.main.x, ZONES.main.x + ZONES.main.w);
  }

  private apply(at: number, op: BoardOp): void {
    switch (op.op) {
      case 'title': return this.opTitle(at, op);
      case 'line': return this.opLine(at, op);
      case 'math': return this.opMath(at, op);
      case 'figure': return this.opFigure(at, op);
      case 'callout': return this.opCallout(at, op);
      case 'point': { const t = this.target('point', op.target); if (t) this.pointAt(at, t); return; }
      case 'highlight': case 'circle': case 'underline': return this.opDecorate(at, op.op, op.target, op.colour);
      case 'erase': return this.opErase(at, op.target);
      case 'page': return this.opPage(at, op);
      case 'split': return this.opSplit(at, op);
      case 'parking': { const t = clean(op.text); if (!t) { this.warn('parking: empty text (dropped)'); return; } return this.parkingAdd(at, t); }
      case 'recap': return this.opRecap(at, op);
      case 'raw': return this.opRaw(at, op.cmd);
      default: this.warn(`unknown op "${String((op as { op?: unknown }).op)}" (dropped)`);
    }
  }
}

function definedId(op: BoardOp): string | undefined {
  switch (op.op) {
    case 'title': case 'line': case 'math': case 'figure': case 'callout': return op.id || undefined;
    case 'raw': { const c = op.cmd as { id?: string; type?: string } | undefined; return c && c.type && isDrawableType(c.type) ? c.id || undefined : undefined; }
    default: return undefined;
  }
}
function targetOf(op: BoardOp): string | undefined {
  switch (op.op) {
    case 'point': case 'highlight': case 'circle': case 'underline': case 'erase': return typeof op.target === 'string' ? op.target.trim() : undefined;
    default: return undefined;
  }
}

/**
 * Lays out one beat's board ops. `narrationWords` = number of words of the narration (pins are clamped to 0..narrationWords).
 * Pure and deterministic; never throws. `state` is not modified — the returned `state` is the one for the next beat.
 */
export function compileBeat(ops: PinnedOp[], state: LayoutState, narrationWords: number): CompiledBeat {
  const N = clampInt(narrationWords, 0, 100000);
  const c = new Compiler(state, N);
  c.run(ops);
  return { commands: c.out, state: c.st, warnings: c.warnings, holds: c.holdList() };
}

