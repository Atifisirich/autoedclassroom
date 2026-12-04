import { describe, expect, it } from 'vitest';
import { BOARD_COMMAND_TYPES, type BoardCommandInput } from '../shared/types';
import { BoardEngine } from './engine';
import { DIAGRAM_IDS } from './diagrams';
import { SAMPLE_COMMANDS } from './testdata';

/** A board with something on it, so that every command (erase, highlight, page.goto…) has an effect. */
function prepared(): BoardEngine {
  const e = new BoardEngine();
  e.apply({ type: 'text.write', id: 'title', content: 'Equivalent fractions', at: [80, 40], size: 64 });
  e.apply({ type: 'math.write', id: 'working', latex: 'x = 4', at: [80, 150] });
  e.apply({ type: 'arrow', id: 'arr', from: [0, 0], to: [50, 50] });
  e.apply({ type: 'page.new', title: 'Second page' });
  e.apply({ type: 'text.write', id: 'second', content: 'Hello', at: [80, 40] });
  return e;
}

describe('BoardEngine', () => {
  it('has a sample for every command type', () => {
    expect(Object.keys(SAMPLE_COMMANDS).sort()).toEqual([...BOARD_COMMAND_TYPES].sort());
  });

  it.each(BOARD_COMMAND_TYPES)('accepts %s and changes the state', (type) => {
    const e = prepared();
    const before = e.getState();
    const snapshot = JSON.stringify(before);
    let calls = 0;
    e.subscribe(() => { calls++; });
    e.apply(SAMPLE_COMMANDS[type]);
    const after = e.getState();
    expect(calls).toBe(1);
    expect(after).not.toBe(before);
    expect(after.rev).toBe(before.rev + 1);
    const strip = (s: string) => s.replace(/"rev":\d+/, '');
    expect(strip(JSON.stringify(after))).not.toBe(strip(snapshot));
    expect(JSON.parse(JSON.stringify(after))).toEqual(after); // serialisable
  });

  it('throws on invalid commands and leaves the state alone', () => {
    const e = new BoardEngine();
    const before = e.getState();
    const bad: unknown[] = [
      { type: 'nonsense' }, {}, null, { type: 'text.write', content: 'no position' }, { type: 'text.write', content: 5, at: [0, 0] },
      { type: 'shape.draw', shape: 'star', points: [] }, { type: 'venn', at: [0, 0], sets: [{ label: 'only one' }] },
      { type: 'sim.start', simId: 'rocket', at: [0, 0] }, { type: 'page.goto', page: -1 }, { type: 'highlight' },
      { type: 'text.write', content: 'x', at: [0, 0], colour: 'pink' },
    ];
    for (const cmd of bad) expect(() => e.apply(cmd as BoardCommandInput)).toThrow();
    expect(e.getState()).toBe(before);
  });

  it('fills defaults, gives ids and stamps bornAt (0 when instant)', () => {
    let t = 1000;
    const e = new BoardEngine({ now: () => t });
    e.apply({ type: 'text.write', content: 'a', at: [0, 0] });
    t = 2000;
    e.apply({ type: 'text.write', content: 'b', at: [0, 60] }, { instant: true });
    const [a, b] = e.getState().pages[0].elements;
    expect(a.id).toBeTruthy(); expect(b.id).toBeTruthy(); expect(a.id).not.toBe(b.id);
    expect(a.cmd.type === 'text.write' && a.cmd.size).toBe(44);
    expect(a.bornAt).toBe(1000);
    expect(b.bornAt).toBe(0);
  });

  it('decorates, erases and clears by target', () => {
    const e = prepared();
    e.apply({ type: 'page.goto', page: 0 });
    e.apply({ type: 'highlight', target: 'title', colour: 'orange' });
    e.apply({ type: 'circle', target: 'title' });
    e.apply({ type: 'underline', target: 'title' });
    e.apply({ type: 'underline', target: 'title', colour: 'blue' }); // replaces the earlier underline
    expect(e.find('title')!.decorations.map((d) => d.kind)).toEqual(['highlight', 'circle', 'underline']);
    expect(e.find('title')!.decorations[2].colour).toBe('blue');
    e.apply({ type: 'erase', target: 'title' });
    expect(e.find('title')).toBeUndefined();
    e.apply({ type: 'clear' });
    expect(e.getState().pages[0].elements).toEqual([]);
    expect(e.getState().pages[1].elements).toHaveLength(1); // other pages untouched
    expect(() => e.apply({ type: 'highlight', target: 'missing' })).not.toThrow();
  });

  it('moves between pages and zooms', () => {
    const e = prepared();
    expect(e.getState().page).toBe(1);
    e.apply({ type: 'zoom', region: [0, 0, 800, 450] });
    expect(e.getState().zoom).toEqual([0, 0, 800, 450]);
    e.apply({ type: 'page.goto', page: 0 });
    expect(e.getState().page).toBe(0);
    expect(e.getState().zoom).toBeNull();
    e.apply({ type: 'page.goto', page: 99 });
    expect(e.getState().page).toBe(1);
    e.apply({ type: 'zoom', region: [10, 10, 100, 100] });
    e.apply({ type: 'zoom', region: null });
    expect(e.getState().zoom).toBeNull();
  });

  it('builds a Recap page from given points, or from titles and big headings', () => {
    const e = prepared();
    e.apply({ type: 'text.write', content: 'small note', at: [0, 300], size: 40 });
    e.apply({ type: 'recap.build' });
    let s = e.getState();
    let recap = s.pages[s.page];
    expect(recap.title).toBe('Recap');
    expect(recap.elements[0].cmd).toMatchObject({ type: 'recap.build', points: ['Equivalent fractions', 'Second page'] });
    e.apply({ type: 'recap.build', points: ['One', 'Two'] });
    s = e.getState(); recap = s.pages[s.page];
    expect(recap.elements[0].cmd).toMatchObject({ points: ['One', 'Two'] });
  });

  it('keeps slider values, resets and unsubscribes', () => {
    const e = new BoardEngine();
    e.apply(SAMPLE_COMMANDS['graph.plot']);
    expect(e.find('graph')!.sliders).toEqual({ m: 1 });
    let calls = 0;
    const off = e.subscribe(() => { calls++; });
    e.setSlider('graph', 'm', 2.5);
    expect(e.find('graph')!.sliders.m).toBe(2.5);
    e.setSlider('graph', 'm', NaN);
    expect(e.find('graph')!.sliders.m).toBe(2.5);
    expect(calls).toBe(1);
    e.reset();
    expect(calls).toBe(2);
    expect(e.getState()).toMatchObject({ pages: [{ elements: [] }], page: 0, zoom: null });
    off();
    e.apply({ type: 'clear' });
    expect(calls).toBe(2);
  });

  it('offers the diagram library', () => {
    for (const id of ['plant_cell', 'animal_cell', 'heart', 'simple_circuit', 'water_cycle', 'photosynthesis', 'digestive_system', 'atom', 'food_chain', 'triangle_types', 'fraction_bar', 'india_map_outline', 'sentence_diagram']) expect(DIAGRAM_IDS).toContain(id);
  });
});
