import { describe, expect, it } from 'vitest';
import type { BoardCommandInput } from '../../shared/types';
import { critiqueScene } from './index';

const text = (id: string, at: [number, number], size = 44, content = 'Hello world'): BoardCommandInput => ({ type: 'text.write', id, content, at, size, width: 600 });
const rules = (cmds: BoardCommandInput[], opts = {}) => critiqueScene(cmds, opts).problems.map((p) => p.rule);

describe('critiqueScene', () => {
  it('accepts a tidy board', () => {
    const r = critiqueScene([text('a', [60, 160]), text('b', [60, 260]), { type: 'highlight', target: 'a' }]);
    expect(r).toMatchObject({ ok: true, problems: [] });
  });

  it('finds overlapping things (but not text inside its own box, nor crossing arrows)', () => {
    expect(rules([text('a', [60, 160]), text('b', [80, 170])])).toEqual(['overlap']);
    const boxed: BoardCommandInput[] = [{ type: 'shape.draw', id: 'k-box', shape: 'rect', points: [[60, 160], [700, 300]], fill: 'blue' }, text('k', [84, 178])];
    expect(rules(boxed)).toEqual([]);
    expect(rules([text('a', [60, 160]), { type: 'arrow', from: [30, 170], to: [400, 190] }])).toEqual([]);
  });

  it('finds things that run off the board', () => {
    expect(rules([text('a', [1500, 160], 44, 'This is long text')])).toContain('out-of-bounds');
    expect(rules([text('a', [60, 880])])).toContain('out-of-bounds');
  });

  it('finds tiny text', () => {
    expect(rules([text('a', [60, 160], 30)])).toEqual(['tiny-text']);
    expect(rules([{ type: 'math.write', id: 'm', latex: 'x', at: [60, 300], size: 20 }])).toEqual(['tiny-text']);
  });

  it('finds more than 9 things on a page, but a new page starts afresh', () => {
    const many = Array.from({ length: 10 }, (_, i) => text(`t${i}`, [60 + (i % 2) * 800, 160 + Math.floor(i / 2) * 120], 40, 'Hi'));
    expect(rules(many)).toEqual(['too-many']);
    expect(rules([...many.slice(0, 9), { type: 'page.new' }, many[9]])).toEqual([]);
  });

  it('finds dangling targets, including erased ones, and accepts ids from before', () => {
    expect(rules([{ type: 'circle', target: 'nope' }])).toEqual(['dangling']);
    expect(rules([text('a', [60, 160]), { type: 'erase', target: 'a' }, { type: 'highlight', target: 'a' }])).toEqual(['dangling']);
    expect(rules([{ type: 'pointer.move', target: 'old' }], { knownIds: ['old'] })).toEqual([]);
    expect(rules([{ type: 'pointer.move', at: [10, 10] }])).toEqual([]);
  });

  it('warns about a half-empty finished page, and about targets on earlier pages', () => {
    const left = [text('a', [60, 160]), text('b', [60, 260]), text('c', [60, 360])];
    const r = critiqueScene([...left, { type: 'page.new' }, text('d', [60, 160])]);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.rule)).toContain('empty-half');
    expect(critiqueScene([...left, { type: 'page.new' }], { strict: true }).ok).toBe(false);
    const old = critiqueScene([text('a', [60, 160]), { type: 'page.new' }, { type: 'highlight', target: 'a' }]);
    expect(old.warnings.map((w) => w.rule)).toEqual(['old-page']);
  });

  it('flags invalid commands and bad timings', () => {
    expect(rules([{ type: 'text.write', content: 4 } as unknown as BoardCommandInput])).toEqual(['bad-command']);
    const r = critiqueScene([{ at: 9, cmd: text('a', [60, 160]) }, { at: -1, cmd: text('b', [60, 300]) }], { narrationWords: 5 });
    expect(r.errors.map((e) => e.rule)).toEqual(['bad-command', 'bad-command']);
  });

  it('seeds from the previous state so cross-beat overlaps are found', () => {
    const initial = { page: 0, used: [{ id: 'old', x: 60, y: 160, w: 400, h: 60 }], cursorY: 240, split: false, ids: { old: 0 } };
    expect(rules([text('new', [100, 170])], { initial })).toEqual(['overlap']);
    expect(rules([{ type: 'highlight', target: 'old' }], { initial })).toEqual([]);
  });
});
