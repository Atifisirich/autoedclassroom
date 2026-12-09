import { describe, expect, it } from 'vitest';
import { BoardCommandSchema, type BoardCommandInput } from '../../shared/types';
import type { BoardOp, PinnedOp } from '../../shared/teaching/types';
import { BoardEngine } from '../engine';
import { compileBeat, critiqueScene, newLayoutState } from './index';
import { countsAsItem } from './common';

const pin = (at: number, op: BoardOp): PinnedOp => ({ at, op });
const types = (b: { commands: { cmd: BoardCommandInput }[] }) => b.commands.map((c) => c.cmd.type);
const find = (b: { commands: { cmd: BoardCommandInput }[] }, id: string) => b.commands.find((c) => (c.cmd as { id?: string }).id === id)?.cmd as Record<string, unknown> | undefined;

describe('compileBeat basics', () => {
  it('puts the title in the strip and writes lines top to bottom in the main column', () => {
    const b = compileBeat([
      pin(0, { op: 'title', text: 'Equivalent fractions' }),
      pin(3, { op: 'line', id: 'l1', text: 'A fraction names part of a whole', role: 'rule' }),
      pin(8, { op: 'line', id: 'l2', text: 'Half of a roti is 1/2' }),
      pin(12, { op: 'line', id: 'l3', text: 'Two quarters make the same half', role: 'note' }),
    ], newLayoutState(), 20);
    expect(b.warnings).toEqual([]);
    const t = b.commands[0].cmd as { at: [number, number]; size: number };
    expect(t.at[1]).toBeLessThan(60); expect(t.size).toBeGreaterThanOrEqual(56);
    const y = (id: string) => (find(b, id)!.at as [number, number])[1];
    expect(y('l1')).toBeLessThan(y('l2')); expect(y('l2')).toBeLessThan(y('l3'));
    for (const id of ['l1', 'l2', 'l3']) { expect(find(b, id)!.size as number).toBeGreaterThanOrEqual(34); expect((find(b, id)!.at as number[])[0]).toBe(60); }
    expect(critiqueScene(b, { initial: newLayoutState() }).ok).toBe(true);
    expect(b.state.ids).toMatchObject({ l1: 0, l2: 0, l3: 0 });
  });

  it('keeps pins and the order of ops pinned to the same word', () => {
    const b = compileBeat([
      pin(5, { op: 'line', id: 'b', text: 'second' }), pin(2, { op: 'line', id: 'a', text: 'first' }), pin(5, { op: 'line', id: 'c', text: 'third' }),
    ], newLayoutState(), 10);
    expect(b.commands.map((c) => [c.at, (c.cmd as { id: string }).id])).toEqual([[2, 'a'], [5, 'b'], [5, 'c']]);
  });

  it('clamps pins into the narration and never throws on junk', () => {
    const junk = [pin(99, { op: 'line', text: 'late' }), pin(-4, { op: 'line', text: 'early' }), pin(Number.NaN, { op: 'line', text: 'nan' }), null, { at: 1 }, pin(1, { op: 'wat' } as unknown as BoardOp), pin(2, { op: 'figure', kind: 'diagram', spec: {} }), pin(2, { op: 'highlight', target: 'nope' })] as unknown as PinnedOp[];
    const b = compileBeat(junk, newLayoutState(), 7);
    expect(b.commands.every((c) => c.at >= 0 && c.at <= 7 && Number.isInteger(c.at))).toBe(true);
    expect(b.warnings.length).toBeGreaterThanOrEqual(4);
    expect(b.warnings.join('\n')).toMatch(/unknown target "nope"/);
  });

  it('generates ids so later beats can target them', () => {
    const s0 = newLayoutState();
    const b1 = compileBeat([pin(0, { op: 'line', text: 'Hello class' })], s0, 4);
    const id = (b1.commands[0].cmd as { id: string }).id;
    expect(id).toBeTruthy();
    const b2 = compileBeat([pin(1, { op: 'highlight', target: id, colour: 'orange' }), pin(2, { op: 'point', target: id })], b1.state, 4);
    expect(b2.warnings).toEqual([]);
    expect(types(b2)).toEqual(['pointer.move', 'highlight', 'pointer.move']);
    expect(s0.used).toEqual([]);   // input state is never modified
  });

  it('moves a gesture that comes before its target to the moment the target is drawn', () => {
    const b = compileBeat([pin(1, { op: 'circle', target: 'ans' }), pin(6, { op: 'line', id: 'ans', text: 'x = 4' })], newLayoutState(), 10);
    expect(b.warnings).toEqual([]);
    expect(b.commands.map((c) => [c.at, c.cmd.type])).toEqual([[6, 'text.write'], [6, 'pointer.move'], [6, 'circle']]);
  });

  it('drops decorations aimed at things on an earlier page, and erased things', () => {
    const s = compileBeat([pin(0, { op: 'line', id: 'old', text: 'old' }), pin(1, { op: 'page' }), pin(2, { op: 'line', id: 'gone', text: 'gone' }), pin(3, { op: 'erase', target: 'gone' }), pin(4, { op: 'highlight', target: 'gone' }), pin(5, { op: 'highlight', target: 'old' })], newLayoutState(), 8);
    expect(s.warnings.some((w) => /unknown target "gone"/.test(w))).toBe(true);
    expect(s.warnings.some((w) => /earlier page/.test(w))).toBe(true);
    expect(types(s)).toContain('erase');
  });

  it('writes a callout as a box plus text, and erases both', () => {
    const b = compileBeat([pin(0, { op: 'callout', id: 'k', tone: 'key', text: 'Same value, different name' }), pin(4, { op: 'erase', target: 'k' })], newLayoutState(), 8);
    expect(b.commands.filter((c) => c.cmd.type === 'shape.draw')).toHaveLength(1);
    const text = find(b, 'k')!;
    expect(String(text.content)).toMatch(/^Remember: /);
    expect(b.commands.filter((c) => c.cmd.type === 'erase').map((c) => (c.cmd as { target: string }).target).sort()).toEqual(['k', 'k-box']);
    expect(critiqueScene(b).ok).toBe(true);
    expect(b.state.used).toEqual([]);
  });

  it('sizes figures sensibly and puts them in the figure column', () => {
    const b = compileBeat([
      pin(0, { op: 'line', id: 'l', text: 'Look at the plant cell' }),
      pin(2, { op: 'figure', id: 'cell', kind: 'diagram', spec: { libraryId: 'plant_cell', labels: ['Nucleus'] }, caption: 'A plant cell' }),
      pin(5, { op: 'figure', id: 'nl', kind: 'numberline', spec: { min: 0, max: 10, marks: [{ value: 3, label: '3' }] } }),
    ], newLayoutState(), 12);
    expect(b.warnings).toEqual([]);
    const cell = find(b, 'cell')!;
    expect(cell.size).toEqual([640, 420]); expect((cell.at as number[])[0]).toBeGreaterThanOrEqual(900);
    expect(find(b, 'cell-cap')).toBeTruthy();
    const nl = find(b, 'nl')!;
    expect(nl.width as number).toBeGreaterThanOrEqual(900);
    expect(b.holds!.some((h) => h.ms >= 1000)).toBe(true);
    expect(critiqueScene(b).ok).toBe(true);
  });

  it('starts a new page, with a "so far" strip, when the page is full', () => {
    const ops: PinnedOp[] = [pin(0, { op: 'title', text: 'Long lesson' })];
    for (let i = 0; i < 20; i++) ops.push(pin(i, { op: 'line', id: `s${i}`, text: `Step number ${i + 1}: do this and then that` }));
    const b = compileBeat(ops, newLayoutState(), 30);
    expect(types(b).filter((t) => t === 'page.new').length).toBeGreaterThanOrEqual(1);
    expect(b.commands.some((c) => String((c.cmd as { content?: string }).content ?? '').startsWith('So far: Long lesson'))).toBe(true);
    expect(b.state.page).toBeGreaterThanOrEqual(1);
    expect(b.warnings).toEqual([]);
    expect(critiqueScene(b, { initial: newLayoutState() }).errors).toEqual([]);
    expect(Object.keys(b.state.ids!).filter((k) => /^s\d+$/.test(k)).length).toBe(20);
  });

  it('splits the board: rules left, steps right, divider between', () => {
    const b = compileBeat([
      pin(0, { op: 'split', left: 'Rule', right: 'Example' }),
      pin(1, { op: 'line', id: 'r', text: 'Multiply top and bottom by the same number', role: 'rule' }),
      pin(3, { op: 'math', id: 'm', latex: '\\frac{1}{2} = \\frac{2}{4}' }),
      pin(5, { op: 'line', id: 'n', text: 'Check it with a picture', role: 'note' }),
    ], newLayoutState(), 10);
    expect(b.warnings).toEqual([]);
    expect(b.state.split).toBe(true);
    expect((find(b, 'r')!.at as number[])[0]).toBe(60);
    expect((find(b, 'm')!.at as number[])[0]).toBeGreaterThanOrEqual(830);
    expect((find(b, 'n')!.at as number[])[0]).toBe(60);
    expect(b.commands[0].cmd).toMatchObject({ type: 'shape.draw', shape: 'line' });
    expect(critiqueScene(b).ok).toBe(true);
  });

  it('keeps the split across an automatic page break', () => {
    const ops: PinnedOp[] = [pin(0, { op: 'split', left: 'A', right: 'B' })];
    for (let i = 0; i < 14; i++) ops.push(pin(1, { op: 'line', id: `x${i}`, text: `A somewhat longer line number ${i} for the split board` }));
    const b = compileBeat(ops, newLayoutState(), 5);
    expect(types(b)).toContain('page.new');
    expect(b.state.split).toBe(true);
    expect(critiqueScene(b, { initial: newLayoutState() }).errors).toEqual([]);
  });

  it('parks questions in the bottom strip and carries them to the next page', () => {
    const b = compileBeat([
      pin(0, { op: 'parking', text: 'Why is zero not a natural number?' }),
      pin(1, { op: 'parking', text: 'Is 1/0 a fraction?' }),
      pin(2, { op: 'page' }),
    ], newLayoutState(), 5);
    const park = b.commands.filter((c) => String((c.cmd as { content?: string }).content ?? '').startsWith('?'));
    expect(park.length).toBe(4);   // two parked, then both redrawn on the new page
  });

  it('writes a recap block and survives a page op with a title', () => {
    const b = compileBeat([pin(0, { op: 'page', title: 'Recap time' }), pin(1, { op: 'recap', points: ['Fractions name parts', 'Equal parts only', 'Simplify by dividing'] })], newLayoutState(), 4);
    expect(b.warnings).toEqual([]);
    expect(critiqueScene(b).ok).toBe(true);
    expect(types(b)).not.toContain('page.new');   // the board was blank already
  });

  it('can erase and rewrite in the same place', () => {
    const s = compileBeat([pin(0, { op: 'line', id: 'w', text: 'Angle i is bigger than r' })], newLayoutState(), 6);
    const y0 = (find(s, 'w')!.at as number[])[1];
    const b = compileBeat([pin(1, { op: 'erase', target: 'w' }), pin(2, { op: 'line', id: 'w2', text: 'Angle i equals angle r' })], s.state, 6);
    expect((find(b, 'w2')!.at as number[])[1]).toBe(y0);
  });

  it('replaces an item that re-uses an id', () => {
    const s = compileBeat([pin(0, { op: 'line', id: 'dup', text: 'one' }), pin(1, { op: 'line', id: 'dup', text: 'two' })], newLayoutState(), 4);
    expect(types(s)).toEqual(['text.write', 'erase', 'text.write']);
    expect(s.state.used.filter((u) => u.id === 'dup')).toHaveLength(1);
  });

  it('passes raw commands through as-is and validates them', () => {
    const b = compileBeat([
      pin(0, { op: 'raw', cmd: { type: 'text.write', id: 'free', content: 'Placed by hand', at: [900, 700], size: 40 } }),
      pin(1, { op: 'raw', cmd: { type: 'text.write', content: 5 } as unknown as BoardCommandInput }),
      pin(2, { op: 'raw', cmd: { type: 'zoom', region: null } }),
    ], newLayoutState(), 4);
    expect(find(b, 'free')!.at).toEqual([900, 700]);
    expect(b.warnings.some((w) => /invalid/.test(w))).toBe(true);
    expect(types(b)).toContain('zoom');
  });

  it('shortens text that is too long for a page instead of overflowing', () => {
    const b = compileBeat([pin(0, { op: 'line', id: 'big', text: 'word '.repeat(400) })], newLayoutState(), 3);
    expect(b.warnings.some((w) => /shortened/.test(w))).toBe(true);
    expect(critiqueScene(b).errors).toEqual([]);
  });

  it('makes holds for pictures and think moments, sorted and within the narration', () => {
    const b = compileBeat([pin(3, { op: 'figure', kind: 'venn', spec: { sets: [{ label: 'A', items: ['1'] }, { label: 'B', items: ['2'] }] } }), pin(5, { op: 'circle', target: 'nothing' })], newLayoutState(), 6);
    expect(b.holds).toEqual([{ at: 6, ms: 1200 }]);
  });

  it('every command it emits plays on the real engine', () => {
    const e = new BoardEngine();
    const b = compileBeat([
      pin(0, { op: 'title', text: 'Reflection' }), pin(1, { op: 'line', id: 'a', text: 'Light bounces off a mirror', role: 'rule' }),
      pin(2, { op: 'figure', id: 'g', kind: 'graph', spec: { fns: [{ expr: 'x^2' }] }, caption: 'y = x squared' }),
      pin(3, { op: 'callout', id: 'c', tone: 'tip', text: 'Draw the normal first' }), pin(4, { op: 'highlight', target: 'a' }), pin(5, { op: 'point', target: 'g' }),
    ], newLayoutState(), 8);
    for (const c of b.commands) { expect(BoardCommandSchema.safeParse(c.cmd).success).toBe(true); e.apply(c.cmd, { instant: true }); }
    expect(e.getState().pages[0].elements.length).toBeGreaterThanOrEqual(5);
  });
});

// ───────────── property tests: random op lists never overlap / run off the board ─────────────
function rng(seed: number): () => number { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const WORDS = 'fraction half quarter whole equal parts numerator denominator simplify multiply divide triangle angle sum perimeter photosynthesis chlorophyll antidisestablishmentarianism'.split(' ');

function randomOps(r: () => number, known: string[]): PinnedOp[] {
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  const text = (min: number, max: number) => Array.from({ length: min + Math.floor(r() * (max - min + 1)) }, () => pick(WORDS)).join(' ');
  const n = 1 + Math.floor(r() * 9);
  const ops: PinnedOp[] = [];
  const mine: string[] = [...known];
  for (let i = 0; i < n; i++) {
    const at = Math.floor(r() * 40);
    const id = r() < 0.6 ? `i${Math.floor(r() * 1000)}` : undefined;
    const k = Math.floor(r() * 17);
    let op: BoardOp;
    switch (k) {
      case 0: op = { op: 'title', id, text: text(1, 14) }; break;
      case 1: case 2: case 3: op = { op: 'line', id, text: text(1, r() < 0.15 ? 90 : 18), role: pick([undefined, 'rule', 'step', 'note', 'label'] as const) }; break;
      case 4: op = r() < 0.5 ? { op: 'math', id, latex: pick(['\\frac{1}{2} + \\frac{1}{3} = \\frac{5}{6}', 'x^2 + y^2 = z^2', '2x + 3 = 11']) } : { op: 'math', id, steps: Array.from({ length: 1 + Math.floor(r() * 9) }, (_, j) => ({ latex: `x_${j} = ${j + 1}`, reason: r() < 0.5 ? text(1, 4) : undefined })) }; break;
      case 5: op = { op: 'figure', id, kind: 'diagram', spec: { libraryId: 'plant_cell', labels: ['Nucleus'] }, caption: r() < 0.5 ? text(1, 8) : undefined }; break;
      case 6: { const kind = pick(['graph', 'geometry', 'sim', 'venn', 'image'] as const); const specs: Record<string, Record<string, unknown>> = { graph: { fns: [{ expr: 'x^2' }], sliders: r() < 0.5 ? [{ name: 'm', min: 0, max: 3, value: 1 }] : [] }, geometry: { elements: [{ el: 'point', parents: [0, 0], name: 'A' }] }, sim: { simId: 'pendulum' }, venn: { sets: [{ label: 'A', items: ['1'] }, { label: 'B', items: ['2'] }] }, image: { assetId: 'leaf' } }; op = { op: 'figure', id, kind, spec: specs[kind] }; break; }
      case 7: op = { op: 'figure', id, kind: 'numberline', spec: { min: 0, max: 10, width: pick([400, 1000, 1400]), marks: [{ value: 2, label: 'two' }], jumps: r() < 0.5 ? [{ from: 2, to: 6, label: '+4' }] : [] } }; break;
      case 8: op = { op: 'figure', id, kind: 'table', spec: { rows: Array.from({ length: 1 + Math.floor(r() * 5) }, () => Array.from({ length: 1 + Math.floor(r() * 6) }, () => pick(WORDS))) } }; break;
      case 9: op = { op: 'figure', id, kind: pick(['timeline', 'bars', 'shape'] as const), spec: {} }; { const kind = (op as { kind: string }).kind; (op as { spec: Record<string, unknown> }).spec = kind === 'timeline' ? { events: [{ when: '1857', label: 'First war' }, { when: '1947', label: 'Independence' }, { when: '1950', label: 'Republic' }] } : kind === 'bars' ? { values: [3, 5, 2, 8], labels: ['a', 'b', 'c', 'd'] } : { shape: 'polygon', points: [[0, 0], [300 + Math.floor(r() * 800), 0], [100, 500]] }; } break;
      case 10: op = { op: 'callout', id, tone: pick(['key', 'warn', 'tip'] as const), text: text(2, r() < 0.2 ? 60 : 16) }; break;
      case 11: op = { op: pick(['highlight', 'circle', 'underline', 'erase', 'point'] as const), target: mine.length && r() < 0.8 ? pick(mine) : 'ghost' } as BoardOp; break;
      case 12: op = { op: 'page', title: r() < 0.5 ? text(1, 4) : undefined }; break;
      case 13: op = { op: 'split', left: text(1, 2), right: text(1, 2) }; break;
      case 14: op = { op: 'parking', text: text(2, r() < 0.3 ? 30 : 8) }; break;
      case 15: op = { op: 'recap', points: Array.from({ length: 1 + Math.floor(r() * 5) }, () => text(2, 10)) }; break;
      default: op = { op: 'raw', cmd: pick<BoardCommandInput>([{ type: 'zoom', region: null }, { type: 'pointer.move', at: [100, 100] }, { type: 'clear' }]) }; break;
    }
    const oid = (op as { id?: string }).id;
    if (oid) mine.push(oid);
    ops.push({ at, op });
  }
  return ops;
}

describe('compileBeat property tests', () => {
  it('200 random op lists never produce overlaps, out-of-bounds, tiny text, > 9 items or dangling targets', () => {
    let beats = 0, pages = 0, cmds = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 7919);
      let state = newLayoutState();
      for (let beat = 0; beat < 3; beat++) {   // threads the state through consecutive beats
        const ids = Object.keys(state.ids ?? {});
        const ops = randomOps(r, ids);
        const N = 40;
        const before = state;
        const out = compileBeat(ops, before, N);
        const crit = critiqueScene(out, { initial: before, narrationWords: N });
        expect(crit.errors, `seed ${seed} beat ${beat}: ${JSON.stringify(crit.errors)}`).toEqual([]);
        expect(out.commands.every((c, i, a) => c.at >= 0 && c.at <= N && (i === 0 || a[i - 1].at <= c.at)), `seed ${seed}: pins monotone`).toBe(true);
        for (const c of out.commands) expect(BoardCommandSchema.safeParse(c.cmd).success, `seed ${seed}: ${JSON.stringify(c.cmd)}`).toBe(true);
        expect(out.state.used.filter((u) => countsAsItem(u.id, u)).length).toBeLessThanOrEqual(9);
        state = out.state; beats++; pages = Math.max(pages, state.page); cmds += out.commands.length;
      }
    }
    expect(beats).toBe(600);
    expect(pages).toBeGreaterThan(1);   // the generator does exercise page breaks
    expect(cmds / beats).toBeGreaterThan(6);   // …and most ops are really placed, not dropped
  });

  it('is deterministic', () => {
    const ops = randomOps(rng(42), []);
    expect(compileBeat(ops, newLayoutState(), 40)).toEqual(compileBeat(ops, newLayoutState(), 40));
  });

  it('plays every random beat on the real engine without throwing', () => {
    for (let seed = 300; seed < 330; seed++) {
      const r = rng(seed);
      const e = new BoardEngine();
      let state = newLayoutState();
      for (let beat = 0; beat < 3; beat++) {
        const out = compileBeat(randomOps(r, Object.keys(state.ids ?? {})), state, 40);
        for (const c of out.commands) e.apply(c.cmd, { instant: true });
        state = out.state;
      }
    }
  });
});
