import { describe, expect, it } from 'vitest';
import { coverageStatus, lagAlerts, plannedToDate, type ChapterCoverage } from './coverage.ts';

describe('coverageStatus', () => {
  it('on track when taught matches the plan and understanding is fine', () => { expect(coverageStatus({ plannedToDate: 6, taught: 6, understood: 0.7 })).toBe('on-track'); });
  it('ahead when more has been taught than planned and understood well', () => { expect(coverageStatus({ plannedToDate: 4, taught: 6, understood: 0.8 })).toBe('ahead'); expect(coverageStatus({ plannedToDate: 4, taught: 6, understood: null })).toBe('ahead'); });
  it('ahead is not claimed when the children did not understand', () => { expect(coverageStatus({ plannedToDate: 4, taught: 6, understood: 0.5 })).toBe('behind'); });
  it('behind when 1-2 periods short', () => { expect(coverageStatus({ plannedToDate: 6, taught: 5, understood: 0.8 })).toBe('behind'); expect(coverageStatus({ plannedToDate: 6, taught: 4, understood: null })).toBe('behind'); });
  it('at risk when 3 or more periods short', () => { expect(coverageStatus({ plannedToDate: 6, taught: 3, understood: 0.8 })).toBe('at-risk'); });
  it('at risk when taught but hardly understood, whatever the pace', () => { expect(coverageStatus({ plannedToDate: 6, taught: 6, understood: 0.39 })).toBe('at-risk'); });
  it('behind when taught on time but understanding is shaky', () => { expect(coverageStatus({ plannedToDate: 6, taught: 6, understood: 0.5 })).toBe('behind'); });
  it('not due yet when nothing is planned and nothing taught', () => { expect(coverageStatus({ plannedToDate: 0, taught: 0, understood: null })).toBe('upcoming'); });
  it('without an approved plan it judges by teaching and understanding only', () => {
    expect(coverageStatus({ plannedToDate: null, taught: 0, understood: null })).toBe('upcoming'); expect(coverageStatus({ plannedToDate: null, taught: 3, understood: 0.8 })).toBe('on-track');
    expect(coverageStatus({ plannedToDate: null, taught: 3, understood: 0.5 })).toBe('behind'); expect(coverageStatus({ plannedToDate: null, taught: 3, understood: 0.2 })).toBe('at-risk');
  });
  it('mastery on a chapter nobody taught yet does not raise an alarm', () => { expect(coverageStatus({ plannedToDate: 0, taught: 0, understood: 0.2 })).toBe('upcoming'); });
});
describe('plannedToDate', () => {
  const items = [{ week: 1, node_id: 'a', periods: 5, status: 'planned' as const }, { week: 2, node_id: 'a', periods: 3, status: 'planned' as const }, { week: 2, node_id: 'b', periods: 2, status: 'planned' as const }, { week: 3, node_id: 'b', periods: 5, status: 'planned' as const }, { week: 2, node_id: 'a', periods: 1, status: 'revision' as const }];
  it('counts only teaching items from weeks before the current one', () => { expect(plannedToDate(items, '2026-07-06', '2026-07-21')).toEqual({ a: 8, b: 2 }); expect(plannedToDate(items, '2026-07-06', '2026-07-07')).toEqual({}); });
});
describe('lagAlerts', () => {
  const row = (o: Partial<ChapterCoverage>): ChapterCoverage & { section: string } => ({ node_id: 'n', name: 'Fractions', planned_to_date: 6, planned_total: 10, taught: 6, understood: 0.8, status: 'on-track', section: '7-C', ...o });
  it('lists only behind / at-risk chapters, worst first, in plain words', () => {
    const a = lagAlerts([row({ status: 'on-track' }), row({ node_id: 'x', status: 'behind', taught: 5, name: 'Ratio' }), row({ node_id: 'y', status: 'at-risk', taught: 2, understood: 0.41, name: 'Fractions' })]);
    expect(a.map((x) => x.node_id)).toEqual(['y', 'x']); expect(a[0].text).toBe('7-C: Fractions — 4 periods behind plan, understood by only 41%'); expect(a[1].text).toMatch(/1 period behind/);
  });
});
