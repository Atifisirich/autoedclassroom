import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardEngine } from '../board/engine';
import type { BoardCommandInput } from '../shared/types';
import type { LiveMsg } from './channel';
import { MirrorEngine, createMirrorSender, onceEvery } from './mirror';

const text = (id: string): BoardCommandInput => ({ type: 'text.write', id, content: id, at: [10, 10], size: 40 });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('MirrorEngine + sender', () => {
  it('forwards live commands one by one', () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    createMirrorSender(e, (m) => out.push(m));
    e.apply(text('a')); e.apply(text('b'));
    expect(out).toEqual([{ t: 'cmd', cmd: text('a') }, { t: 'cmd', cmd: text('b') }]);
  });
  it('batches instant commands (a replay) and keeps the order with live ones', async () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    createMirrorSender(e, (m) => out.push(m), { chunk: 2 });
    e.reset();
    for (const id of ['a', 'b', 'c']) e.apply(text(id), { instant: true });
    e.apply(text('d'));                                            // live: flushes the replay first
    expect(out.map((m) => m.t)).toEqual(['board.reset', 'cmds', 'cmds', 'cmd']);
    expect((out[1] as any).cmds).toHaveLength(2);
    expect((out[2] as any).cmds).toHaveLength(1);
  });
  it('flushes a replay on the next tick when nothing live follows', async () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    createMirrorSender(e, (m) => out.push(m));
    e.apply(text('a'), { instant: true });
    expect(out).toEqual([]);
    await vi.advanceTimersByTimeAsync(5);
    expect(out).toEqual([{ t: 'cmds', cmds: [text('a')] }]);
  });
  it('a reset clears what was waiting and tells the tablets', () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    createMirrorSender(e, (m) => out.push(m));
    e.apply(text('a'), { instant: true });
    e.reset();
    expect(out).toEqual([{ t: 'board.reset' }]);
    expect(e.log).toEqual([]);
  });
  it('does not forward a command the board refused', () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    createMirrorSender(e, (m) => out.push(m));
    expect(() => e.apply({ type: 'nonsense' } as any)).toThrow();
    expect(out).toEqual([]);
    expect(e.log).toEqual([]);
  });
  it('syncAll sends the whole board for a tablet that joins late, and it rebuilds the same board', () => {
    const e = new MirrorEngine(); const out: LiveMsg[] = [];
    const s = createMirrorSender(e, (m) => out.push(m), { chunk: 3 });
    for (let i = 0; i < 7; i++) e.apply(text(`t${i}`));
    out.length = 0;
    s.syncAll();
    expect(out[0]).toEqual({ t: 'board.reset' });
    const student = new BoardEngine();
    for (const m of out) { if (m.t === 'cmds') m.cmds.forEach((c) => student.apply(c, { instant: true })); }
    expect(student.getState().pages[0].elements.map((x) => x.id)).toEqual(e.getState().pages[0].elements.map((x) => x.id));
    expect(out.filter((m) => m.t === 'cmds')).toHaveLength(3);
  });
  it('dispose detaches and a broken sender cannot break the board', () => {
    const e = new MirrorEngine();
    const s = createMirrorSender(e, () => { throw new Error('channel closed'); });
    expect(() => e.apply(text('a'))).not.toThrow();
    s.dispose();
    expect(e.onApply).toBeNull();
  });
});

describe('onceEvery', () => {
  it('answers a burst of requests once per window', () => {
    const fn = vi.fn(); const f = onceEvery(3000, fn);
    f(); f(); f();
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3100);
    expect(fn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
