// Board engine: applies validated board commands (schema v1) to a serialisable BoardState.
// Pure TypeScript — no DOM, no React. The renderer (BoardStage) subscribes and draws the state.
import { BoardCommandSchema, type BoardCommand, type BoardCommandInput } from '../shared/types';

export type BoardColour = 'ink' | 'blue' | 'red' | 'green' | 'orange' | 'purple' | 'grey';
type NonDrawable = 'page.new' | 'page.goto' | 'highlight' | 'circle' | 'underline' | 'zoom' | 'erase' | 'clear' | 'pointer.move';
/** Commands that put something on the page. */
export type DrawableCommand = Exclude<BoardCommand, { type: NonDrawable }>;
export type DrawableOf<T extends DrawableCommand['type']> = Extract<DrawableCommand, { type: T }>;

export interface Decoration { kind: 'highlight' | 'circle' | 'underline'; colour?: BoardColour; bornAt: number }
export interface BoardElement<C extends DrawableCommand = DrawableCommand> {
  id: string;
  /** The parsed command (defaults filled in). For recap.build, `points` is always resolved. */
  cmd: C;
  /** Engine clock time (ms) when the element appeared; 0 = show finished, no animation. */
  bornAt: number;
  decorations: Decoration[];
  /** Live values of sliders / simulation parameters changed by touch. */
  sliders: Record<string, number>;
}
/** The teacher's pen. `bornAt` is the engine clock time of the move (0 = replayed instantly: not shown). */
export interface PointerState { target?: string; at?: [number, number]; bornAt: number }
export interface BoardPage { title?: string; elements: BoardElement[] }
export type ZoomRegion = [x: number, y: number, w: number, h: number];
export interface BoardState {
  pages: BoardPage[];
  /** Index of the page being shown. */
  page: number;
  zoom: ZoomRegion | null;
  /** Clock time of the last zoom change (0 = jump, no animation). */
  zoomAt: number;
  /** The teacher's pen (null = put away). */
  pointer: PointerState | null;
  /** Increases by one on every change. */
  rev: number;
}
export interface BoardEngineOptions { now?: () => number }

const isDrawable = (c: BoardCommand): c is DrawableCommand =>
  !(['page.new', 'page.goto', 'highlight', 'circle', 'underline', 'zoom', 'erase', 'clear', 'pointer.move'] as string[]).includes(c.type);
const defaultNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const fresh = (): BoardState => ({ pages: [{ elements: [] }], page: 0, zoom: null, zoomAt: 0, pointer: null, rev: 0 });

export class BoardEngine {
  private state: BoardState = fresh();
  private listeners = new Set<() => void>();
  private counter = 0;
  private readonly now: () => number;

  constructor(opts: BoardEngineOptions = {}) { this.now = opts.now ?? defaultNow; }

  /** Validates with BoardCommandSchema (invalid → throws) and applies. `instant` = no animation. */
  apply(input: BoardCommandInput, opts: { instant?: boolean } = {}): void {
    const cmd = BoardCommandSchema.parse(input);
    const t = opts.instant ? 0 : Math.max(1, this.now());
    const s = this.state;
    switch (cmd.type) {
      case 'page.new':
        this.commit({ ...s, pages: [...s.pages, { title: cmd.title, elements: [] }], page: s.pages.length, zoom: null, zoomAt: 0, pointer: null });
        return;
      case 'page.goto':
        // Going past the last page shows the last page rather than failing mid-lesson.
        this.commit({ ...s, page: Math.min(cmd.page, s.pages.length - 1), zoom: null, zoomAt: 0, pointer: null });
        return;
      case 'highlight': case 'circle': case 'underline': {
        const deco: Decoration = { kind: cmd.type, colour: cmd.colour, bornAt: t };
        this.commit(this.mapElement(cmd.target, (el) => ({ ...el, decorations: [...el.decorations.filter((d) => d.kind !== deco.kind), deco] })));
        return;
      }
      case 'zoom':
        this.commit({ ...s, zoom: cmd.region, zoomAt: t });
        return;
      case 'pointer.move': {
        // Instant (replay) moves leave the pen where the lesson left it, but unseen (bornAt 0).
        const pointer: PointerState | null = cmd.hide || (!cmd.target && !cmd.at) ? null : { ...(cmd.target ? { target: cmd.target } : {}), ...(cmd.at ? { at: cmd.at } : {}), bornAt: t };
        this.commit({ ...s, pointer });
        return;
      }
      case 'erase':
        this.commit({ ...s, pages: s.pages.map((p) => (p.elements.some((e) => e.id === cmd.target) ? { ...p, elements: p.elements.filter((e) => e.id !== cmd.target) } : p)) });
        return;
      case 'clear':
        this.commit({ ...s, pages: s.pages.map((p, i) => (i === s.page ? { ...p, elements: [] } : p)), zoom: null, zoomAt: 0, pointer: null });
        return;
      case 'recap.build': {
        const points = cmd.points && cmd.points.length ? cmd.points : this.collectRecapPoints();
        const el = this.makeElement({ ...cmd, points }, t);
        this.commit({ ...s, pages: [...s.pages, { title: 'Recap', elements: [el] }], page: s.pages.length, zoom: null, zoomAt: 0, pointer: null });
        return;
      }
      default:
        if (isDrawable(cmd)) this.addElement(this.makeElement(cmd, t));
    }
  }

  reset(): void { this.counter = 0; const rev = this.state.rev + 1; this.state = { ...fresh(), rev }; this.emit(); }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  getState(): BoardState { return this.state; }

  /** Sets a slider / simulation parameter of an element (graph sliders, sim controls). */
  setSlider(elementId: string, name: string, value: number): void {
    if (!Number.isFinite(value)) return;
    this.commit(this.mapElement(elementId, (el) => ({ ...el, sliders: { ...el.sliders, [name]: value } })));
  }

  /** Finds an element by id on any page. */
  find(id: string): BoardElement | undefined {
    for (const p of this.state.pages) { const e = p.elements.find((x) => x.id === id); if (e) return e; }
    return undefined;
  }

  // ── internals ──
  private makeElement(cmd: DrawableCommand, bornAt: number): BoardElement {
    const id = cmd.id && cmd.id.length ? cmd.id : `el${++this.counter}`;
    const sliders: Record<string, number> = {};
    if (cmd.type === 'graph.plot') for (const sl of cmd.sliders) sliders[sl.name] = sl.value;
    return { id, cmd: { ...cmd, id }, bornAt, decorations: [], sliders };
  }
  private addElement(el: BoardElement): void {
    const s = this.state;
    // Re-using an id replaces the earlier element (on whichever page it was) so targets stay unambiguous.
    const pages = s.pages.map((p, i) => {
      const kept = p.elements.some((e) => e.id === el.id) ? p.elements.filter((e) => e.id !== el.id) : p.elements;
      return i === s.page ? { ...p, elements: [...kept, el] } : kept === p.elements ? p : { ...p, elements: kept };
    });
    this.commit({ ...s, pages });
  }
  private mapElement(id: string, f: (el: BoardElement) => BoardElement): BoardState {
    const s = this.state;
    return { ...s, pages: s.pages.map((p) => (p.elements.some((e) => e.id === id) ? { ...p, elements: p.elements.map((e) => (e.id === id ? f(e) : e)) } : p)) };
  }
  private collectRecapPoints(): string[] {
    const out: string[] = [];
    for (const p of this.state.pages) {
      if (p.title && p.title !== 'Recap') out.push(p.title);
      for (const e of p.elements) if (e.cmd.type === 'text.write' && e.cmd.size >= 52) out.push(e.cmd.content.replace(/\s*\n\s*/g, ' '));
    }
    return [...new Set(out)];
  }
  private commit(next: BoardState): void { this.state = { ...next, rev: this.state.rev + 1 }; this.emit(); }
  private emit(): void { for (const fn of [...this.listeners]) fn(); }
}
