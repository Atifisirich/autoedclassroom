import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Beat, Blueprint, NextBeatRequest } from '../shared/teaching/types';
import { clockTTS } from '../board/player';

const fakeApi = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../lib/api', () => ({ api: fakeApi }));

import { BeatRunner } from './beatRunner';
import { layoutApi, layoutReady, teacherApi, brainReady, unwrapBlueprint } from './deps';

const words = 'Today we add fractions with the same bottom number. Look at the board and watch the pizza slices carefully.';
const beats: Beat[] = [
  { id: 'b0', move: 'hook', narration: words, ops: [{ at: 0, op: { op: 'title', text: 'Adding fractions' } }, { at: 3, op: { op: 'line', text: 'Same bottom, add the tops', role: 'rule' } }] },
  { id: 'b1', move: 'worked', narration: words, ops: [{ at: 0, op: { op: 'math', latex: '\\frac{1}{4}+\\frac{2}{4}=\\frac{3}{4}' } }, { at: 5, op: { op: 'callout', text: 'Bottom stays the same', tone: 'key' } }, { at: 8, op: { op: 'point', target: 'x' } }] },
  { id: 'b2', move: 'recap', narration: words, ops: [{ at: 0, op: { op: 'recap', points: ['Same bottom', 'Add the tops'] } }] },
];
const bp: Blueprint = {
  v: 2, topic: 'Fractions', grade: 7, subject: 'Maths', board: 'CBSE', durationMin: 40, goals: ['g'], prerequisites: [], misconceptions: [], examples: [], analogies: [], checks: {}, recap: ['r'], tier: 'A',
  seeds: beats.map((b, i) => ({ id: `s${i}`, move: b.move, goal: 'g', beat: b })),
};

beforeEach(() => { vi.useFakeTimers(); for (const k of Object.keys(fakeApi)) delete fakeApi[k]; });
afterEach(() => { vi.useRealTimers(); });

describe('deps: other builders\' pieces', () => {
  it('the layout engine is present', () => { expect(layoutReady()).toBe(true); });
  it('missing teacher-brain methods become stubs that say "not ready"', async () => {
    expect(brainReady()).toBe(false);
    await expect(teacherApi().nextBeat({} as NextBeatRequest)).rejects.toThrow(/not ready/);
    await expect(teacherApi().answerAndDraw({} as any)).rejects.toThrow(/not ready/);
    await expect(teacherApi().blueprintGet('x')).rejects.toThrow(/not ready/);
    expect(teacherApi().blueprintList).toBeUndefined();
  });
  it('picks up the real methods as soon as they exist', async () => {
    fakeApi.nextBeat = vi.fn(async () => ({ beat: beats[0] }));
    fakeApi.blueprintList = vi.fn(async () => []);
    expect(brainReady()).toBe(true);
    await expect(teacherApi().nextBeat({} as NextBeatRequest)).resolves.toEqual({ beat: beats[0] });
    expect(teacherApi().blueprintList).toBeDefined();
  });
  it('unwrapBlueprint handles both shapes', () => { expect(unwrapBlueprint({ blueprint: bp })).toBe(bp); expect(unwrapBlueprint(bp)).toBe(bp); });
});

describe('BeatRunner with the real layout engine', () => {
  it('teaches a blueprint from its pre-built beats with no brain at all (stubs throw "not ready")', async () => {
    const l = layoutApi();
    const runner = new BeatRunner({ blueprint: bp, orgId: 'o', sectionId: 's', persona: { name: 'Meera Ma\'am', languages: ['en'], style: 'warm', paceWpm: 130, honorific: "Ma'am" }, api: teacherApi(), tts: clockTTS(6000), ...l, online: () => true });
    const warnings: string[] = []; runner.on('warning', (m) => warnings.push(m));
    const fin = vi.fn(); runner.on('finished', fin);
    await runner.start();
    for (let t = 0; t < 120_000 && !fin.mock.calls.length; t += 25) await vi.advanceTimersByTimeAsync(25);
    expect(fin).toHaveBeenCalled();
    expect(warnings).toEqual([]);
    const st = runner.engine.getState();
    const texts = st.pages.flatMap((p) => p.elements.map((e) => e.cmd.type));
    expect(texts.length).toBeGreaterThan(3);
    expect(runner.getState().fallbacks).toBeGreaterThanOrEqual(3);          // every beat came from the blueprint
    runner.dispose();
  });
});
