import { describe, expect, it } from 'vitest';
import { countsFromEvents, detectRapidAnswers, levelOf, scoreEvents, scoreSession, similarityStrength } from './signals';

describe('review score', () => {
  it('is zero and says so when nothing happened', () => {
    const r = scoreSession({ counts: {} });
    expect(r.score).toBe(0); expect(r.level).toBe('none'); expect(r.reasons).toEqual([]); expect(r.summary).toMatch(/nothing unusual/i);
  });
  it('explains every point and never takes action', () => {
    const r = scoreSession({ counts: { app_background: 2, copy_paste_attempt: 1, network_drop: 3 } });
    expect(r.score).toBe(16 + 6 + 6);
    expect(r.reasons.map((x) => x.kind)).toEqual(['app_background', 'copy_paste_attempt', 'network_drop']);
    expect(r.reasons.reduce((a, x) => a + x.points, 0)).toBe(r.score);
    expect(r.reasons[0].text).toBe('Left the exam app 2 times.');
    expect(r.action).toBe('none');
    expect(r.summary).toMatch(/not proof/i);
    expect(r.caveats.join(' ')).toMatch(/Wi-Fi/);
  });
  it('caps each signal and the total at 100', () => {
    const r = scoreSession({ counts: { devtools: 40, multiple_faces: 40, app_background: 40, unpinned: 40, screenshot_attempt: 40 } });
    expect(r.reasons.find((x) => x.kind === 'devtools')!.points).toBe(50);
    expect(r.score).toBe(100); expect(r.level).toBe('high');
  });
  it('adds long absences from the time away', () => {
    const r = scoreSession({ counts: { app_background: 1 }, awayMs: 4 * 60_000 });
    expect(r.reasons.find((x) => x.kind === 'long_absence')!.points).toBe(15);
    expect(r.reasons.find((x) => x.kind === 'long_absence')!.text).toMatch(/4 minutes/);
  });
  it('levels', () => { expect([0, 19, 20, 39, 40, 69, 70].map(levelOf)).toEqual(['none', 'none', 'low', 'low', 'medium', 'medium', 'high']); });
  it('ignores staff actions and notes practice mode', () => {
    const r = scoreEvents([{ kind: 'paused' }, { kind: 'resumed' }, { kind: 'extra_time' }, { kind: 'resume' }, { kind: 'app_background', detail: { ms: 90_000 } }], true);
    expect(r.reasons.map((x) => x.kind).sort()).toEqual(['app_background', 'long_absence']);
    expect(r.caveats.join(' ')).toMatch(/practice mode/i);
    expect(countsFromEvents([{ kind: 'a' }, { kind: 'a' }, { kind: 'b' }])).toEqual({ a: 2, b: 1 });
  });
});

describe('rapid answers', () => {
  const mk = (gaps: number[]) => { let t = 0; return gaps.map((g, i) => ({ qid: `q${i}`, atMs: (t += g), textLen: 40 })); };
  it('flags a long run of too-fast answers only', () => {
    expect(detectRapidAnswers(mk([20000, 300, 300, 300, 300, 300, 300])).flagged).toBe(true);
    expect(detectRapidAnswers(mk([20000, 300, 300, 20000, 300, 300, 20000])).flagged).toBe(false);
  });
  it('allows more time for long questions', () => {
    const t = [{ qid: 'a', atMs: 0, textLen: 10 }, { qid: 'b', atMs: 3000, textLen: 400 }];
    expect(detectRapidAnswers(t, 1).rapid).toBe(1); // 400 chars need 10 s
  });
});

describe('similarity strength', () => {
  it('weighs identical wrong answers against chance', () => {
    expect(similarityStrength({ same_wrong: 6, expected_by_chance: 2, ratio: 1 })).toBe('strong');
    expect(similarityStrength({ same_wrong: 4, expected_by_chance: 1.3, ratio: 0.8 })).toBe('notable');
    expect(similarityStrength({ same_wrong: 3, expected_by_chance: 2.5, ratio: 0.9 })).toBe('weak');
  });
});
