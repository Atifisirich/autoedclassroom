import { describe, expect, it } from 'vitest';
import { addCatchupSlot, buildWeeks, mondayOf, orderChapters, planTerm, prereqViolations, weekOf, weekSummary, type PlanChapter, type PlanInput } from './planner.ts';

const ch = (id: string, seq: number, periods: number, prereqs: string[] = []): PlanChapter => ({ id, name: `Ch ${id}`, seq, periods, prereqs });
// 2026-07-06 is a Monday
const base = (over: Partial<PlanInput> = {}): PlanInput => ({ chapters: [ch('a', 1, 5), ch('b', 2, 5), ch('c', 3, 5)], start: '2026-07-06', end: '2026-08-14', periodsPerWeek: 5, revisionEvery: 0, examBufferDays: 0, ...over });
const sum = (xs: { periods: number }[]) => xs.reduce((s, x) => s + x.periods, 0);

describe('dates', () => {
  it('finds Mondays and week numbers', () => {
    expect(mondayOf('2026-07-09')).toBe('2026-07-06'); expect(mondayOf('2026-07-12')).toBe('2026-07-06'); expect(mondayOf('2026-07-06')).toBe('2026-07-06');
    expect(weekOf('2026-07-06', '2026-07-06')).toBe(1); expect(weekOf('2026-07-13', '2026-07-06')).toBe(2); expect(weekOf('2026-07-08', '2026-07-08')).toBe(1);
  });
});
describe('planTerm basics', () => {
  it('places every period, in order, with no week over capacity', () => {
    const r = planTerm(base()); expect(r.unplaced).toEqual([]);
    const content = r.items.filter((i) => i.status === 'planned'); expect(sum(content)).toBe(15);
    for (const w of r.weeks) expect(sum(r.items.filter((i) => i.week === w.week))).toBeLessThanOrEqual(w.capacity);
    expect(content.map((i) => i.node_id)).toEqual(['a', 'b', 'c']);
  });
  it('is deterministic', () => { expect(planTerm(base())).toEqual(planTerm(base())); });
  it('fills leftover weeks with spare revision', () => {
    const r = planTerm(base()); const spare = r.items.filter((i) => i.status === 'revision'); expect(sum(spare)).toBe(r.weeks.reduce((s, w) => s + w.capacity, 0) - 15);
    expect(spare.every((i) => i.node_id === 'c')).toBe(true);
  });
  it('splits a chapter that is longer than a week across weeks', () => {
    const r = planTerm(base({ chapters: [ch('a', 1, 12)] })); expect(r.items.filter((i) => i.node_id === 'a' && i.status === 'planned').map((i) => i.periods)).toEqual([5, 5, 2]);
  });
  it('rejects an end before the start', () => { expect(planTerm(base({ end: '2026-07-01' })).warnings[0]).toMatch(/before/); });
  it('warns and reports unplaced periods when the syllabus does not fit', () => {
    const r = planTerm(base({ end: '2026-07-17', chapters: [ch('a', 1, 8), ch('b', 2, 8)] }));
    expect(sum(r.unplaced)).toBe(6); expect(r.unplaced[0].node_id).toBe('b'); expect(r.warnings.join()).toMatch(/does not fit/);
  });
});
describe('holidays and calendar', () => {
  it('skips a holiday week entirely', () => {
    const r = planTerm(base({ calendar: [{ kind: 'holiday', title: 'Dussehra break', start: '2026-07-13', end: '2026-07-19' }] }));
    expect(r.weeks[1].capacity).toBe(0); expect(r.weeks[1].notes[0]).toMatch(/Dussehra/); expect(r.items.some((i) => i.week === 2)).toBe(false);
  });
  it('reduces capacity for a single holiday day', () => {
    const w = buildWeeks(base({ calendar: [{ kind: 'holiday', start: '2026-07-08', end: '2026-07-08' }] })); expect(w[0].capacity).toBe(4);
  });
  it('does not count weekends and respects a Mon-Sat school week', () => {
    expect(buildWeeks(base({ teachingDays: [1, 2, 3, 4, 5, 6], periodsPerWeek: 6 }))[0].capacity).toBe(6);
    expect(buildWeeks(base())[0].teachingDays).toBe(5);
  });
  it('a partial first week has proportionally fewer periods', () => { expect(buildWeeks(base({ start: '2026-07-08' }))[0].capacity).toBe(3); });
  it('events do not remove teaching time', () => { expect(buildWeeks(base({ calendar: [{ kind: 'event', title: 'Sports day', start: '2026-07-08', end: '2026-07-08' }] }))[0].capacity).toBe(5); });
});
describe('exam windows and buffers', () => {
  const cal = [{ kind: 'exam_window' as const, title: 'Term 1 exams', start: '2026-08-03', end: '2026-08-07' }];
  it('no teaching inside the exam window', () => {
    const r = planTerm(base({ calendar: cal, examBufferDays: 0 })); expect(r.weeks[4].capacity).toBe(0); expect(r.items.some((i) => i.week === 5)).toBe(false);
  });
  it('turns the last teaching days before the window into exam revision, not new content', () => {
    const r = planTerm(base({ calendar: cal, examBufferDays: 3, chapters: [ch('a', 1, 40)] }));
    const buf = r.items.filter((i) => i.status === 'exam_buffer'); expect(sum(buf)).toBe(3); expect(buf[0].week).toBe(4);
    const w4 = r.items.filter((i) => i.week === 4 && i.status === 'planned'); expect(sum(w4)).toBe(2);
  });
  it('the buffer reaches back across a holiday week', () => {
    const r = planTerm(base({ calendar: [...cal, { kind: 'holiday', start: '2026-07-27', end: '2026-07-31' }], examBufferDays: 3 }));
    expect(r.items.filter((i) => i.status === 'exam_buffer').map((i) => i.week)).toEqual([3]);
  });
});
describe('revision slots', () => {
  it('reserves one revision period every 4th teaching week', () => {
    const r = planTerm(base({ revisionEvery: 4, chapters: [ch('a', 1, 40)] })); const rev = r.items.filter((i) => i.status === 'revision'); expect(rev.map((i) => i.week)).toEqual([4]);
    expect(sum(r.items.filter((i) => i.week === 4 && i.status === 'planned'))).toBe(4);
  });
  it('revision targets the chapter just taught', () => { expect(planTerm(base({ revisionEvery: 2, chapters: [ch('a', 1, 40)] })).items.find((i) => i.status === 'revision')!.node_id).toBe('a'); });
});
describe('prerequisite ordering', () => {
  it('teaches prerequisites first even when seq says otherwise', () => {
    const cs = [ch('a', 1, 2, ['c']), ch('b', 2, 2), ch('c', 3, 2)]; expect(orderChapters(cs).order.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(planTerm(base({ chapters: cs })).order).toEqual(['b', 'c', 'a']);
  });
  it('handles chains and ties by seq', () => { expect(orderChapters([ch('x', 5, 1), ch('y', 1, 1, ['x']), ch('z', 2, 1)]).order.map((c) => c.id)).toEqual(['z', 'x', 'y']); });
  it('survives a cycle with a warning', () => { const o = orderChapters([ch('a', 1, 1, ['b']), ch('b', 2, 1, ['a'])]); expect(o.order).toHaveLength(2); expect(o.warnings[0]).toMatch(/Circular/); });
  it('honours a manual order but warns about broken prerequisites', () => {
    const cs = [ch('a', 1, 2), ch('b', 2, 2, ['a'])]; const r = planTerm(base({ chapters: cs, order: ['b', 'a'] }));
    expect(prereqViolations(['b', 'a'], cs)).toEqual([{ chapter: 'b', needs: 'a' }]); expect(r.warnings.join()).toMatch(/prerequisite/);
  });
  it('ignores prerequisites that are not in the plan', () => { expect(orderChapters([ch('a', 1, 1, ['zzz'])]).order).toHaveLength(1); });
});
describe('catch-up re-plan keeps approved past weeks fixed', () => {
  const full = () => planTerm(base({ chapters: [ch('a', 1, 10), ch('b', 2, 10)], periodsPerWeek: 5, end: '2026-09-04' }));
  it('past weeks are untouched and flagged locked', () => {
    const p = full(); const re = planTerm({ ...base({ chapters: [ch('a', 1, 10), ch('b', 2, 10)], end: '2026-09-04' }), fixed: p.items, today: '2026-07-20', done: { a: 10 } });
    const past = re.items.filter((i) => i.week < 3); expect(past.map(({ locked, ...r }) => r)).toEqual(p.items.filter((i) => i.week < 3)); expect(past.every((i) => i.locked)).toBe(true); expect(re.fromWeek).toBe(3);
  });
  it('periods the class missed come back as catch-up, first, before new chapters', () => {
    const p = full(); const re = planTerm({ ...base({ chapters: [ch('a', 1, 10), ch('b', 2, 10)], end: '2026-09-04' }), fixed: p.items, today: '2026-07-20', done: { a: 7 } });
    const future = re.items.filter((i) => i.week >= 3 && i.node_id); expect(future[0]).toMatchObject({ node_id: 'a', status: 'catchup', periods: 3 }); expect(sum(re.items.filter((i) => i.node_id === 'b' && i.status === 'planned'))).toBe(10);
  });
  it('a one-tap catch-up slot adds periods without moving past weeks', () => {
    const p = full(); const input = base({ chapters: [ch('a', 1, 10), ch('b', 2, 10)], end: '2026-09-04' });
    const r = addCatchupSlot(p, input, 'a', 2, '2026-07-20'); expect(r.items.filter((i) => i.status === 'catchup' && i.node_id === 'a').reduce((s, i) => s + i.periods, 0)).toBe(2);
    expect(r.items.filter((i) => i.week < 3).map(({ locked, ...x }) => x)).toEqual(p.items.filter((i) => i.week < 3));
  });
  it('uses the planned amounts as taught when no `done` is given (nothing missed)', () => {
    const p = full(); const re = planTerm({ ...base({ chapters: [ch('a', 1, 10), ch('b', 2, 10)], end: '2026-09-04' }), fixed: p.items, today: '2026-07-20' });
    expect(re.items.some((i) => i.status === 'catchup')).toBe(false); expect(sum(re.items.filter((i) => i.status === 'planned'))).toBe(20);
  });
});
describe('summaries', () => {
  it('writes a rule-based week summary', () => {
    const r = planTerm(base({ calendar: [{ kind: 'holiday', title: 'Diwali', start: '2026-07-13', end: '2026-07-19' }] }));
    expect(weekSummary(r.weeks[0], r.items)).toMatch(/Ch a/); expect(weekSummary(r.weeks[1], r.items)).toMatch(/No classes.*Diwali/);
  });
});
