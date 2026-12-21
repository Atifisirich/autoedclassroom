import { describe, expect, it } from 'vitest';
import { examVisible, remindersDue, resultsVisible, upcomingExams } from './release.ts';

const now = Date.parse('2026-09-10T08:00:00Z');
describe('release rules', () => {
  it('drafts are never visible', () => { expect(examVisible({ status: 'draft' }, now)).toBe(false); expect(examVisible({ status: 'draft', release_at: '2026-01-01T00:00:00Z' }, now)).toBe(false); });
  it('a scheduled exam with no release date is visible at once', () => { expect(examVisible({ status: 'scheduled' }, now)).toBe(true); });
  it('stays hidden until release_at, then appears by itself', () => {
    const e = { status: 'scheduled', release_at: '2026-09-11T00:00:00Z' }; expect(examVisible(e, now)).toBe(false); expect(examVisible(e, Date.parse('2026-09-11T00:00:00Z'))).toBe(true);
  });
  it('results need the released status AND the results date', () => {
    expect(resultsVisible({ status: 'closed' }, now)).toBe(false);
    expect(resultsVisible({ status: 'results_released', results_release_at: '2026-09-12T00:00:00Z' }, now)).toBe(false);
    expect(resultsVisible({ status: 'results_released', results_release_at: '2026-09-09T00:00:00Z' }, now)).toBe(true); expect(resultsVisible({ status: 'results_released' }, now)).toBe(true);
  });
  it('upcoming lists visible scheduled/live exams, soonest first', () => {
    const l = [{ id: 1, status: 'scheduled', starts_at: '2026-09-20T05:00:00Z' }, { id: 2, status: 'scheduled', starts_at: '2026-09-15T05:00:00Z' }, { id: 3, status: 'scheduled', starts_at: '2026-09-12T05:00:00Z', release_at: '2026-09-11T00:00:00Z' }, { id: 4, status: 'closed' }, { id: 5, status: 'draft' }];
    expect(upcomingExams(l, now).map((e) => e.id)).toEqual([2, 1]);
  });
  it('queues the announcement at release and one reminder the day before, each once', () => {
    const e = { status: 'scheduled', release_at: '2026-09-01T00:00:00Z', starts_at: '2026-09-11T05:00:00Z' };
    expect(remindersDue(e, now, {})).toEqual(['announce', 'reminder']); expect(remindersDue(e, now, { announce: true })).toEqual(['reminder']); expect(remindersDue(e, now, { announce: true, reminder: true })).toEqual([]);
    expect(remindersDue({ ...e, release_at: '2026-09-20T00:00:00Z' }, now, {})).toEqual([]); expect(remindersDue({ ...e, status: 'draft' }, now, {})).toEqual([]);
    expect(remindersDue({ ...e, starts_at: '2026-09-30T05:00:00Z' }, now, {})).toEqual(['announce']);
  });
});
