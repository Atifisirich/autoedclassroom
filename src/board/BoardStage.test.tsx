import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARD_COMMAND_TYPES, type BoardCommandInput, type Question } from '../shared/types';
import { BoardStage, fitRegion } from './BoardStage';
import { DIAGRAM_IDS, diagramLabels } from './diagrams';
import { BoardEngine } from './engine';
import { SIM_IDS } from './sims';
import { SAMPLE_COMMANDS } from './testdata';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const QUESTIONS: Record<string, Question> = { q1: { id: 'q1', type: 'mcq', text: 'Which fraction equals one half?', options: ['2/4', '1/3', '3/4'], answer: '2/4', marks: 1 } };
let host: HTMLDivElement, root: Root;
let errors: { mock: { calls: unknown[][] }; mockRestore(): void };

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  expect(errors.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => !/not implemented/i.test(m))).toEqual([]);
  errors.mockRestore();
});
const frames = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

/** Every drawable command type on the board at once (animated), plus decorations, on two pages. */
function fullBoard(instant: boolean): BoardEngine {
  const e = new BoardEngine();
  const order: BoardCommandInput['type'][] = ['text.write', 'math.write', 'shape.draw', 'arrow', 'stroke', 'graph.plot', 'geometry.construct', 'diagram.insert', 'image.insert', 'sim.start', 'table.draw', 'numberline', 'venn', 'timeline', 'poll.show', 'student_work.show', 'highlight', 'circle', 'underline', 'zoom'];
  for (const t of order) e.apply(SAMPLE_COMMANDS[t], { instant });
  return e;
}

describe('BoardStage', () => {
  it('renders a state containing every command type without throwing', async () => {
    const engine = fullBoard(false);
    act(() => root.render(<BoardStage engine={engine} interactive questions={QUESTIONS} pollTally={{ counts: { '2/4': 12, '1/3': 3 }, total: 15, answer: '2/4' }} />));
    const svg = host.querySelector('svg.board-svg')!;
    expect(svg).toBeTruthy();
    const types = () => [...host.querySelectorAll('[data-el-type]')].map((n) => n.getAttribute('data-el-type'));
    expect(types().sort()).toEqual(['arrow', 'diagram.insert', 'geometry.construct', 'graph.plot', 'image.insert', 'math.write', 'numberline', 'poll.show', 'shape.draw', 'sim.start', 'stroke', 'student_work.show', 'table.draw', 'text.write', 'timeline', 'venn'].sort());
    for (const n of host.querySelectorAll('[data-el-type]')) expect(n.childNodes.length, n.getAttribute('data-el-type')!).toBeGreaterThan(0);
    await frames(120); // a few animation frames
    expect(host.textContent).toContain('Which fraction equals one half?');
    expect(host.textContent).toContain('15 answered');
    expect(host.textContent).toContain("Asha's");
    expect(host.querySelector('.katex')).toBeTruthy();
    expect(host.querySelectorAll('input[type="range"]').length).toBeGreaterThanOrEqual(3); // graph slider + pendulum controls

    // The remaining command types, applied live while mounted: every one must render.
    const done = new Set<string>(['text.write', 'math.write', 'shape.draw', 'arrow', 'stroke', 'graph.plot', 'geometry.construct', 'diagram.insert', 'image.insert', 'sim.start', 'table.draw', 'numberline', 'venn', 'timeline', 'poll.show', 'student_work.show', 'highlight', 'circle', 'underline', 'zoom']);
    for (const t of ['pointer.move', 'erase', 'page.new', 'recap.build', 'page.goto', 'clear'] as const) { act(() => engine.apply(SAMPLE_COMMANDS[t])); done.add(t); await frames(20); }
    expect([...done].sort()).toEqual([...BOARD_COMMAND_TYPES].sort());
    expect(host.querySelector('.board-indicator')!.textContent).toContain('1 / 3');
    act(() => engine.apply({ type: 'page.goto', page: 2 }));
    expect(host.textContent).toContain('Recap');
    expect(types()).toEqual(['recap.build']);
  });

  it('shows the finished board at once for instant commands, with marks and a 16:9 zoom', () => {
    const engine = fullBoard(true);
    act(() => root.render(<BoardStage engine={engine} className="mine" style={{ width: 800 }} />));
    const stage = host.firstElementChild as HTMLElement;
    expect(stage.className).toBe('board-stage mine');
    expect(stage.style.width).toBe('800px');
    const svg = host.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 800 450');
    expect(host.textContent).toContain('Equivalent fractions');
    expect(host.textContent).toContain('take 3 from both sides');
    expect(host.querySelectorAll('input[type="range"]').length).toBe(0); // not interactive → no controls
    expect(host.textContent).toContain('m = 1');
    // highlight sits behind the elements; circle and underline are drawn over them
    const pageG = svg.querySelector('.board-page')!;
    const kids = [...pageG.children];
    const firstEl = kids.findIndex((k) => k.hasAttribute('data-el-id'));
    expect(firstEl).toBe(1);
    expect(kids[0].tagName.toLowerCase()).toBe('rect');
    expect(kids.slice(-2).every((k) => k.tagName.toLowerCase() === 'path')).toBe(true);
    expect(kids.filter((k) => !k.hasAttribute('data-el-id'))).toHaveLength(3);
    act(() => engine.apply({ type: 'zoom', region: null }, { instant: true }));
    expect(svg.getAttribute('viewBox')).toBe('0 0 1600 900');
  });

  it('animates the zoom', async () => {
    const engine = new BoardEngine();
    act(() => root.render(<BoardStage engine={engine} />));
    const svg = host.querySelector('svg')!;
    act(() => engine.apply({ type: 'zoom', region: [800, 450, 400, 225] }));
    await frames(60);
    const mid = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect(mid[2]).toBeLessThan(1600);
    await frames(900);
    expect(svg.getAttribute('viewBox')).toBe('800 450 400 225');
    expect(fitRegion([0, 0, 100, 800])).toEqual([0, 0, 800 * 16 / 9, 800]);
    expect(fitRegion([1500, 800, 400, 225])).toEqual([1200, 675, 400, 225]);
    expect(fitRegion(null)).toEqual([0, 0, 1600, 900]);
  });

  it('draws every diagram (labels filter; empty = all) and every simulation', async () => {
    const engine = new BoardEngine();
    act(() => root.render(<BoardStage engine={engine} interactive />));
    for (const id of DIAGRAM_IDS) {
      const all = diagramLabels(id);
      expect(all.length, id).toBeGreaterThan(1);
      act(() => { engine.apply({ type: 'clear' }); engine.apply({ type: 'diagram.insert', id: 'd', libraryId: id, at: [100, 100] }, { instant: true }); });
      const g = host.querySelector('[data-el-id="d"]')!;
      expect(g.querySelectorAll('path, circle, ellipse, rect, line, polygon').length, id).toBeGreaterThan(5);
      expect(g.querySelectorAll('text[stroke="#fbf8ef"]').length, id).toBe(all.length);
      act(() => engine.apply({ type: 'diagram.insert', id: 'd', libraryId: id, at: [100, 100], labels: [all[0].toUpperCase()] }, { instant: true }));
      const shown = host.querySelector('[data-el-id="d"]')!.querySelectorAll('text[stroke="#fbf8ef"]');
      expect(shown.length, id).toBe(1);
    }
    act(() => engine.apply({ type: 'diagram.insert', id: 'd', libraryId: 'not_in_library', at: [100, 100] }));
    expect(host.textContent).toContain('not in library');
    expect(SIM_IDS.sort()).toEqual(['fraction_pizza', 'number_balance', 'pendulum', 'place_value', 'projectile', 'reaction']);
    for (const simId of SIM_IDS) {
      act(() => { engine.apply({ type: 'clear' }); engine.apply({ type: 'sim.start', id: 's', simId: simId as 'pendulum', at: [100, 100] }); });
      await frames(50);
      const g = host.querySelector('[data-el-id="s"]')!;
      expect(g.querySelectorAll('path, circle, rect, line').length, simId).toBeGreaterThan(4);
      expect(g.querySelectorAll('input[type="range"]').length, simId).toBeGreaterThan(0);
    }
    // touch controls reach the engine
    act(() => { engine.apply({ type: 'clear' }); engine.apply({ type: 'sim.start', id: 's', simId: 'fraction_pizza', at: [100, 100], params: { numerator: 1, denominator: 4 } }, { instant: true }); });
    expect(host.textContent).toContain('1 of 4 equal parts');
    act(() => engine.setSlider('s', 'numerator', 3));
    expect(host.textContent).toContain('3 of 4 equal parts');
    act(() => { engine.apply({ type: 'clear' }); engine.apply({ type: 'sim.start', id: 's', simId: 'place_value', at: [100, 100], params: { number: 345 } }, { instant: true }); });
    expect(host.textContent).toContain('345 = 300 + 40 + 5');
    act(() => { engine.apply({ type: 'clear' }); engine.apply({ type: 'sim.start', id: 's', simId: 'number_balance', at: [100, 100], params: { left: [3, 4], right: [7] } }, { instant: true }); });
    expect(host.textContent).toContain('Balanced');
  });

  it('graph sliders call engine.setSlider and redraw the curve', () => {
    const engine = new BoardEngine();
    engine.apply(SAMPLE_COMMANDS['graph.plot'], { instant: true });
    act(() => root.render(<BoardStage engine={engine} interactive />));
    const curve = () => host.querySelector('[data-el-id="graph"] g[clip-path] path')!.getAttribute('d');
    const before = curve();
    expect(before).toMatch(/^M/);
    const input = host.querySelector('input[type="range"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(input, '2'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(engine.find('graph')!.sliders.m).toBe(2);
    expect(curve()).not.toBe(before);
  });

  it('reports stylus strokes in board units', () => {
    const engine = new BoardEngine();
    const strokes: [number, number][][] = [];
    act(() => root.render(<BoardStage engine={engine} draw={{ colour: 'blue', onStroke: (p) => strokes.push(p) }} />));
    const layer = host.querySelector('.board-draw') as HTMLDivElement;
    const stage = host.firstElementChild as HTMLElement;
    stage.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 450, right: 900, bottom: 500, x: 100, y: 50, toJSON: () => ({}) });
    const fire = (type: string, x: number, y: number) => {
      const ev = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.defineProperty(ev, 'pointerId', { value: 1 });
      act(() => { layer.dispatchEvent(ev); });
    };
    fire('pointerdown', 100, 50);
    fire('pointermove', 500, 275);
    expect(host.querySelector('svg > path')).toBeTruthy(); // the stroke is visible while drawing
    fire('pointermove', 900, 500);
    fire('pointerup', 900, 500);
    expect(strokes).toEqual([[[0, 0], [800, 450], [1600, 900]]]);
    expect(host.querySelector('svg > path')).toBeNull();
    act(() => root.render(<BoardStage engine={engine} draw={null} />));
    expect(host.querySelector('.board-draw')).toBeNull();
  });

  it('keeps the board up when one element cannot be drawn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const engine = new BoardEngine();
    engine.apply({ type: 'text.write', id: 'ok', content: 'Still here', at: [100, 100] }, { instant: true });
    engine.apply({ type: 'student_work.show', id: 'bad', submissionId: 's', strokes: [{ points: 'x' }, 5, null], text: 'fine' }, { instant: true });
    engine.apply({ type: 'venn', id: 'v3', at: [100, 300], sets: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] }, { instant: true });
    engine.apply({ type: 'image.insert', id: 'img', assetId: 'no such picture', at: [800, 100] }, { instant: true });
    engine.apply({ type: 'graph.plot', id: 'g', at: [800, 400], fns: [{ expr: 'alert(1)' }, { expr: '1/x' }] }, { instant: true });
    act(() => root.render(<BoardStage engine={engine} />));
    expect(host.textContent).toContain('Still here');
    expect(host.textContent).toContain('Picture not available');
    expect(host.querySelectorAll('[data-el-id="v3"] ellipse, [data-el-id="v3"] circle').length).toBeGreaterThanOrEqual(3);
    warn.mockRestore();
  });
});
