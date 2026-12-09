import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blueprint } from '../shared/teaching/types';

const store = new Map<string, unknown>();
vi.mock('./cache', () => ({ cacheGet: async (k: string) => store.get(k), cachePut: async (k: string, v: unknown) => { store.set(k, v); } }));

import { blueprintForPeriod, downloadPack, listPacks, loadPack, packLines, removePack } from './pack';

const bp = (over: Partial<Blueprint> = {}): Blueprint => ({
  v: 2, topic: 'Fractions', grade: 7, subject: 'Maths', board: 'CBSE', durationMin: 40, goals: ['g'], prerequisites: [], misconceptions: [], examples: [], analogies: [], checks: {}, recap: ['r'], tier: 'A',
  seeds: [
    { id: 's0', move: 'hook', goal: 'x', beat: { id: 'b0', move: 'hook', narration: 'Welcome to class.', ops: [], translations: { hi: 'कक्षा में स्वागत है।', te: 'తరగతికి స్వాగతం.' } } },
    { id: 's1', move: 'explain', goal: 'y', beat: { id: 'b1', move: 'explain', narration: 'Welcome to class.', ops: [] } },
    { id: 's2', move: 'explain', goal: 'z' },
  ],
  ...over,
});
beforeEach(() => store.clear());

describe('packLines', () => {
  it('lists each distinct line once per language, plus the safe beats', () => {
    const l = packLines(bp(), ['en', 'hi']);
    expect(l.filter((x) => x.text === 'Welcome to class.')).toHaveLength(1);
    expect(l.some((x) => x.lang === 'hi' && x.text.includes('स्वागत'))).toBe(true);
    expect(l.some((x) => x.lang === 'te')).toBe(false);
    expect(l.some((x) => /think about this together/.test(x.text))).toBe(true);
  });
});

describe('downloadPack', () => {
  it('stores the blueprint and warms the voice cache, reporting progress', async () => {
    const warm = vi.fn(async () => 1); const progress: string[] = [];
    const meta = await downloadPack({ blueprintId: 'bp1', get: async () => ({ blueprint: bp(), tier: 'A' }), langs: ['en', 'te'], warm, onProgress: (p) => progress.push(`${p.phase}`) });
    expect(meta).toMatchObject({ blueprintId: 'bp1', seeds: 3, prebuilt: 2, langs: ['en', 'te'] });
    expect(meta.audio.cached).toBe(meta.audio.total);
    expect(warm).toHaveBeenCalled();
    expect(progress[0]).toBe('blueprint'); expect(progress.at(-1)).toBe('done');
    const back = await loadPack('bp1');
    expect(back?.blueprint.topic).toBe('Fractions');
    expect((await listPacks()).map((m) => m.blueprintId)).toEqual(['bp1']);
  });
  it('accepts a bare blueprint', async () => {
    await expect(downloadPack({ blueprintId: 'b', get: async () => bp() })).resolves.toMatchObject({ audio: { total: 0 } });
  });
  it('audio failures do not fail the download', async () => {
    const meta = await downloadPack({ blueprintId: 'b', get: async () => bp(), warm: async () => { throw new Error('429'); } });
    expect(meta.audio.cached).toBe(0);
    expect(await loadPack('b')).not.toBeNull();
  });
  it('rejects something that is not a blueprint and stores nothing', async () => {
    await expect(downloadPack({ blueprintId: 'x', get: async () => ({ nope: true }) as any })).rejects.toThrow(/not a teaching blueprint/);
    expect(await loadPack('x')).toBeNull();
  });
  it('can be cancelled between clips', async () => {
    const signal = { aborted: false };
    const warm = vi.fn(async () => { signal.aborted = true; return 1; });
    await downloadPack({ blueprintId: 'b', get: async () => bp(), warm, signal, concurrency: 1 });
    expect(warm).toHaveBeenCalledTimes(1);
  });
  it('removePack forgets it', async () => {
    await downloadPack({ blueprintId: 'b', get: async () => bp() });
    await removePack('b');
    expect(await loadPack('b')).toBeNull();
    expect(await listPacks()).toEqual([]);
  });
});

describe('blueprintForPeriod', () => {
  it('online: uses the server copy and refreshes the pack', async () => {
    await downloadPack({ blueprintId: 'b', get: async () => bp() });
    const r = await blueprintForPeriod('b', async () => bp({ topic: 'Fractions v2' }), true);
    expect(r).toMatchObject({ fromPack: false, blueprint: { topic: 'Fractions v2' } });
    expect((await loadPack('b'))?.blueprint.topic).toBe('Fractions v2');
  });
  it('server down: teaches from the pack', async () => {
    await downloadPack({ blueprintId: 'b', get: async () => bp() });
    const r = await blueprintForPeriod('b', async () => { throw new Error('network'); }, true);
    expect(r.fromPack).toBe(true);
  });
  it('offline: teaches from the pack', async () => {
    await downloadPack({ blueprintId: 'b', get: async () => bp() });
    const get = vi.fn();
    expect((await blueprintForPeriod('b', get, false)).fromPack).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });
  it('offline with no pack: says what to do', async () => {
    await expect(blueprintForPeriod('nope', async () => bp(), false)).rejects.toThrow(/Download it while connected/);
  });
});
