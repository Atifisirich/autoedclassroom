import { describe, expect, it } from 'vitest';
import type { Segment } from '../../shared/types';
import { LOST_COOLDOWN_MS, clock, decidePace, drillQuestions, findHarder, housePoints, lostDecision, mentorName, nextAllowed, paceAfterPolls, pollKindFor, pollSeconds, precedingStep, prevAllowed } from './teaching';

const seg = (id: string, kind: Segment['kind'], extra: Partial<Segment> = {}): Segment => ({ id, kind, title: id, narration: 'x', commands: [], ...extra });

describe('pace decision after a quick check', () => {
  it('70 % or more → praise and continue', () => {
    for (const a of [0.7, 0.85, 1]) { const d = decidePace({ accuracy: a, kind: 'check' }); expect(d.action).toBe('continue'); expect(d.flag).toBe(false); expect(d.band).toBe('high'); }
    expect(decidePace({ accuracy: 0.95, kind: 'exit' }).say).toMatch(/Excellent/);
  });
  it('40–70 % → explain once more another way', () => {
    for (const a of [0.4, 0.55, 0.69]) { const d = decidePace({ accuracy: a, kind: 'check' }); expect(d.action).toBe('reteach_alt'); expect(d.flag).toBe(false); }
    expect(decidePace({ accuracy: 0.5, kind: 'prior' }).action).toBe('reteach_alt');
  });
  it('under 40 % on the prior-knowledge check → revise the earlier idea at a slower pace', () => {
    const d = decidePace({ accuracy: 0.39, kind: 'prior' });
    expect(d.action).toBe('revise_prereq'); expect(d.pace).toBe(0.8); expect(d.flag).toBe(false);
  });
  it('under 40 % on any other check → re-teach and flag', () => {
    for (const kind of ['check', 'exit', 'you_try']) { const d = decidePace({ accuracy: 0.1, kind }); expect(d.action).toBe('reteach_flag'); expect(d.flag).toBe(true); }
    expect(decidePace({ accuracy: 0, kind: 'check' }).action).toBe('reteach_flag');
  });
  it('nobody answered → carry on without judging the class', () => {
    const d = decidePace({ accuracy: null, kind: 'check' });
    expect(d.action).toBe('continue'); expect(d.band).toBe('no_answers'); expect(d.flag).toBe(false);
    expect(decidePace({ accuracy: NaN, kind: 'prior' }).band).toBe('no_answers');
  });
  it('maps lesson parts to poll kinds and timers', () => {
    expect(pollKindFor('prior')).toBe('prior'); expect(pollKindFor('check')).toBe('check'); expect(pollKindFor('exit')).toBe('exit'); expect(pollKindFor('you_try')).toBe('you_try'); expect(pollKindFor('step')).toBe('check');
    expect(pollSeconds({ type: 'mcq' })).toBe(30); expect(pollSeconds({ type: 'numeric' })).toBe(45);
  });
});

describe('"I\'m lost" rule', () => {
  const base = { total: 40, pace: 1, now: 1_000_000 };
  it('triggers at the threshold and lowers pace by 0.15', () => {
    const d = lostDecision({ ...base, count: 10, threshold: 0.25 });
    expect(d.trigger).toBe(true); expect(d.pace).toBe(0.85); expect(d.ratio).toBe(0.25);
  });
  it('does not trigger below the threshold', () => {
    expect(lostDecision({ ...base, count: 9, threshold: 0.25 })).toMatchObject({ trigger: false, pace: 1 });
  });
  it('uses 25 % when the school has not set a threshold', () => {
    expect(lostDecision({ ...base, count: 10 }).trigger).toBe(true);
    expect(lostDecision({ ...base, count: 10, threshold: 0 }).trigger).toBe(true);
    expect(lostDecision({ ...base, count: 12, threshold: 0.5 }).trigger).toBe(false);
  });
  it('never goes below 0.7', () => {
    expect(lostDecision({ ...base, count: 30, pace: 0.8 }).pace).toBe(0.7);
    expect(lostDecision({ ...base, count: 30, pace: 0.7 }).pace).toBe(0.7);
  });
  it('waits 90 seconds before slowing down again', () => {
    expect(lostDecision({ ...base, count: 30, lastAt: base.now - LOST_COOLDOWN_MS + 1 }).trigger).toBe(false);
    expect(lostDecision({ ...base, count: 30, lastAt: base.now - LOST_COOLDOWN_MS }).trigger).toBe(true);
  });
  it('ignores an empty class', () => {
    expect(lostDecision({ ...base, total: 0, count: 0 }).trigger).toBe(false);
    expect(lostDecision({ ...base, count: 0, threshold: 0.0001 }).trigger).toBe(false);
  });
});

describe('pace rises slowly', () => {
  it('after two checks in a row at 85 %+', () => {
    expect(paceAfterPolls([0.9, 0.85], 1)).toBe(1.05);
    expect(paceAfterPolls([0.2, 0.9, 0.95], 0.85)).toBe(0.9);
  });
  it('not after one, or when one of the last two was lower or unanswered', () => {
    expect(paceAfterPolls([0.9], 1)).toBe(1);
    expect(paceAfterPolls([0.9, 0.8], 1)).toBe(1);
    expect(paceAfterPolls([0.9, null], 1)).toBe(1);
  });
  it('is capped at 1.15', () => {
    expect(paceAfterPolls([1, 1], 1.12)).toBe(1.15);
    expect(paceAfterPolls([1, 1], 1.15)).toBe(1.15);
  });
});

describe('lesson navigation helpers', () => {
  const segs = [seg('hook', 'hook'), seg('prior', 'prior'), seg('s1', 'step'), seg('w1', 'worked'), seg('c1', 'check'), seg('s2', 'step'), seg('try-stretch', 'you_try'), seg('recap', 'recap'), seg('exit', 'exit')];
  it('finds the step a question belongs to', () => {
    expect(precedingStep(segs, 4)).toBe(2);
    expect(precedingStep(segs, 8)).toBe(5);
    expect(precedingStep(segs, 1)).toBe(0); // only the opening came before
    expect(precedingStep(segs, 0)).toBe(-1);
  });
  it('finds a harder example not shown yet', () => {
    expect(findHarder({ segments: segs }, new Set(), 2)).toBe(3);
    expect(findHarder({ segments: segs }, new Set([3]), 2)).toBe(6);
    expect(findHarder({ segments: segs }, new Set([3, 6]), 2)).toBe(-1);
    expect(findHarder({ segments: segs }, new Set(), 5)).toBe(3); // looks back when nothing lies ahead
  });
  it('revision mode walks only recap / worked / check / exit', () => {
    const kinds: Segment['kind'][] = ['recap', 'worked', 'check', 'exit'];
    expect(nextAllowed(segs, 0, kinds)).toBe(3);
    expect(nextAllowed(segs, 5, kinds)).toBe(7);
    expect(nextAllowed(segs, 9, kinds)).toBe(-1);
    expect(prevAllowed(segs, 6, kinds)).toBe(4);
    expect(nextAllowed(segs, 0, null)).toBe(0);
  });
  it('builds a drill from the lesson questions without repeats', () => {
    const qs = drillQuestions({ segments: [seg('c', 'check', { question: 'q2' }), seg('e', 'exit', { question: 'q2' })], questions: { q1: { id: 'q1', type: 'mcq', text: 'a', marks: 1 }, q2: { id: 'q2', type: 'mcq', text: 'b', marks: 1 } } });
    expect(qs.map((q) => q.id)).toEqual(['q2', 'q1']);
  });
  it('gives house points for answering, never per student', () => {
    const roster = [{ id: 'a', house: 'Red' }, { id: 'b', house: 'Red' }, { id: 'c', house: 'Blue' }, { id: 'd', house: null }];
    expect(housePoints(roster, ['b'], { Red: 2 })).toEqual({ Red: 3, Blue: 1 });
    expect(housePoints(roster, null, { Red: 2 })).toEqual({ Red: 2 });
  });
  it('formats small things', () => {
    expect(clock(125)).toBe('2:05'); expect(clock(-3)).toBe('0:00');
    expect(mentorName('anita.rao@school.in')).toBe('Anita Rao'); expect(mentorName(null)).toBe('your mentor');
  });
});
