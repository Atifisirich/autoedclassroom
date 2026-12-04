import { describe, expect, it } from 'vitest';
import { canDecide, decisionState, extras, groupSeries, kpiDisplay, latestPerSection, normaliseBrief, normaliseDaily, normaliseDashboard, normaliseWeekly, paceTone, shortDay, sortDecisions } from './lib';

const hasRoles = (...mine: string[]) => (...roles: string[]) => roles.some((r) => mine.includes(r));

describe('decision permission: agents propose, people approve', () => {
  const d = { needs_role: 'principal', status: 'proposed', created_at: '2026-01-02' };
  it('only the role a proposal is waiting for may act', () => {
    expect(canDecide(d, hasRoles('principal'))).toBe(true);
    expect(canDecide(d, hasRoles('coordinator', 'admin'))).toBe(false);
    expect(canDecide({ ...d, needs_role: '' }, hasRoles('principal'))).toBe(false);
  });
  it('nobody can act on a proposal that is already decided', () => {
    for (const status of ['approved', 'rejected', 'done']) expect(canDecide({ ...d, status }, hasRoles('principal'))).toBe(false);
  });
  it('says who a proposal is waiting for', () => {
    expect(decisionState(d, hasRoles('principal'))).toEqual({ kind: 'act', label: 'Needs your decision' });
    expect(decisionState(d, hasRoles('coordinator'))).toEqual({ kind: 'waiting', label: 'Waiting for principal' });
    expect(decisionState({ ...d, needs_role: 'reviewer' }, hasRoles())).toEqual({ kind: 'waiting', label: 'Waiting for lesson reviewer' });
    expect(decisionState({ ...d, status: 'rejected' }, hasRoles('principal'))).toEqual({ kind: 'closed', label: 'Rejected' });
  });
  it('puts mine first, then waiting, then decided — newest first within each', () => {
    const list = [
      { id: 'old-closed', needs_role: 'principal', status: 'approved', created_at: '2026-01-01' },
      { id: 'waiting', needs_role: 'coordinator', status: 'proposed', created_at: '2026-01-05' },
      { id: 'mine-old', needs_role: 'principal', status: 'proposed', created_at: '2026-01-02' },
      { id: 'mine-new', needs_role: 'principal', status: 'proposed', created_at: '2026-01-04' },
    ];
    expect(sortDecisions(list, hasRoles('principal')).map((x) => x.id)).toEqual(['mine-new', 'mine-old', 'waiting', 'old-closed']);
    expect(list[0].id).toBe('old-closed');
  });
});

describe('daily class report', () => {
  const content = {
    section: '6-A', date: '2026-01-12',
    sessions: [{ title: 'Fractions', subject: 'Mathematics', mode: 'full_teach', accuracy: 0.62, exit_accuracy: 71, lost_signals: 4, doubts: [{}, {}] }, { doubts: 3 }],
    syllabus: { taught: 18, planned: '20' }, mastery: { avg: 0.66, weak_topics: [{ name: 'Equivalent fractions', avg: 0.41 }, 'Decimals', {}] },
    need_help: [{ name: 'Ravi', weak: [{ name: 'Fractions' }, 'Decimals'] }, 'Meena', { weak: 'x' }],
    worksheets: { assigned: 30, submitted: 24, avg_pct: 68 }, behaviour_notes: [{ student: 'Ravi', note: 'private detail' }], issues: ['Projector failed', { text: 'Low exit score' }],
    board_uptime: 0.99,
  };
  it('reads the documented shape', () => {
    const d = normaliseDaily(content);
    expect(d.section).toBe('6-A');
    expect(d.sessions[0]).toEqual({ title: 'Fractions', subject: 'Mathematics', mode: 'full_teach', accuracy: 0.62, exitAccuracy: 0.71, lost: 4, doubts: 2 });
    expect(d.sessions[1]).toMatchObject({ title: 'Class', accuracy: null, doubts: 3, lost: 0 });
    expect(d.syllabus).toEqual({ taught: 18, planned: 20 });
    expect(d.mastery.weak).toEqual([{ name: 'Equivalent fractions', avg: 0.41 }, { name: 'Decimals', avg: null }]);
    expect(d.needHelp).toEqual([{ name: 'Ravi', weak: 'Fractions, Decimals' }, { name: 'Meena', weak: '' }]);
    expect(d.worksheets).toEqual({ assigned: 30, submitted: 24, avg: 0.68 });
    expect(d.issues).toEqual(['Projector failed', 'Low exit score']);
    expect(d.extras).toEqual({ board_uptime: 0.99 });
  });
  it('carries behaviour only as a count — never the notes themselves', () => {
    const d = normaliseDaily(content);
    expect(d.behaviourNotes).toBe(1);
    expect(JSON.stringify(d)).not.toContain('private detail');
    expect(normaliseDaily({ behaviour_notes: 3 }).behaviourNotes).toBe(3);
  });
  it('survives empty, null and wrongly shaped content', () => {
    for (const odd of [null, undefined, 'text', 42, [], { sessions: 'none', syllabus: 7, mastery: [], need_help: {}, issues: 'x' }]) {
      const d = normaliseDaily(odd);
      expect(d.sessions).toEqual([]); expect(d.needHelp).toEqual([]); expect(d.issues).toEqual([]);
      expect(d.syllabus).toEqual({ taught: null, planned: null }); expect(d.mastery.avg).toBeNull(); expect(d.worksheets).toBeNull();
    }
  });
  it('keeps the newest report per class', () => {
    const r = (id: string, section_id: string | null, period_start: string, created_at: string) => ({ id, section_id, period_start, created_at });
    const out = latestPerSection([r('a', 's1', '2026-01-10', 't1'), r('b', 's1', '2026-01-12', 't1'), r('c', 's2', '2026-01-11', 't1'), r('d', 's1', '2026-01-12', 't2'), r('e', null, '2026-01-01', 't1')]);
    expect(out.map((x) => x.id).sort()).toEqual(['c', 'd', 'e']);
  });
  it('colours syllabus pace', () => {
    expect(paceTone(19, 20)).toBe('green'); expect(paceTone(17, 20)).toBe('amber'); expect(paceTone(10, 20)).toBe('red');
    expect(paceTone(null, 20)).toBeUndefined(); expect(paceTone(5, 0)).toBeUndefined();
  });
});

describe('weekly report', () => {
  it('reads sections, behind, remedial groups, substitutions and risks', () => {
    const w = normaliseWeekly({
      week: '2026-W03', sections: [{ label: '6-A', pace: 0.9, accuracy: 64, coverage: 0.4 }, { section: '6-B' }],
      behind: ['6-B Science', { section: '7-A', subject: 'Maths', lag: 3, detail: { x: 1 } }], remedial_groups: [{ topic: 'Fractions', section: '6-A', students: ['Ravi', { name: 'Meena' }] }, {}],
      substitutions: [{ label: 'Tuesday P3', covered_by: 'AI full teach' }], risks: ['Exam in 2 weeks'], notes: 'free text',
    });
    expect(w.week).toBe('2026-W03');
    expect(w.sections).toEqual([{ label: '6-A', pace: 0.9, accuracy: 0.64, coverage: 0.4 }, { label: '6-B', pace: null, accuracy: null, coverage: null }]);
    expect(w.behind).toEqual(['6-B Science', '7-A — subject Maths, lag 3']);
    expect(w.remedial).toEqual([{ topic: 'Fractions', section: '6-A', students: ['Ravi', 'Meena'] }, { topic: 'Topic', section: '', students: [] }]);
    expect(w.substitutions).toEqual(['Tuesday P3 — covered by AI full teach']);
    expect(w.risks).toEqual(['Exam in 2 weeks']);
    expect(w.extras).toEqual({ notes: 'free text' });
  });
  it('survives odd content', () => {
    for (const odd of [null, 'x', [], { sections: {}, behind: 'x' }]) expect(normaliseWeekly(odd)).toMatchObject({ sections: [], behind: [], remedial: [], substitutions: [], risks: [] });
  });
});

describe('principal morning brief', () => {
  it('reads the documented shape', () => {
    const b = normaliseBrief({
      date: '2026-01-12', headline: ['Attendance 94%', { text: 'Two classes behind' }], attendance: { students_pct: 94, staff_absent: ['Mr Rao', { name: 'Ms Devi' }], auto_cover: 2 },
      behind: [{ section: '7-A', subject: 'Maths', lag: 1 }, { section: '6-B', subject: 'Science', lag: '2 chapters' }, '8-C'],
      at_risk: ['a', 'b', 'c'], classes_today: 22, fees: { due: 120000, collected: '90000', defaulters: [1, 2] }, ai_cost: { month_inr: 4000, limit_inr: 5000 }, weather: 'rain',
    });
    expect(b.headline).toEqual(['Attendance 94%', 'Two classes behind']);
    expect(b.attendance).toEqual({ studentsPct: 0.94, staffAbsent: ['Mr Rao', 'Ms Devi'], autoCover: 2 });
    expect(b.behind).toEqual([{ section: '7-A', subject: 'Maths', lag: '1 period behind' }, { section: '6-B', subject: 'Science', lag: '2 chapters' }, { section: '8-C', subject: '', lag: '' }]);
    expect(b.atRisk).toBe(3); expect(b.classesToday).toBe(22);
    expect(b.fees).toEqual({ due: 120000, collected: 90000, defaulters: 2 });
    expect(b.aiCost).toEqual({ month: 4000, limit: 5000, share: 0.8 });
    expect(b.extras).toEqual({ weather: 'rain' });
  });
  it('a single headline string and missing parts are fine', () => {
    const b = normaliseBrief({ headline: 'All well', at_risk: 4, ai_cost: { month_inr: 10 } });
    expect(b.headline).toEqual(['All well']); expect(b.atRisk).toBe(4); expect(b.fees).toBeNull(); expect(b.aiCost).toEqual({ month: 10, limit: null, share: null });
    expect(normaliseBrief(null)).toMatchObject({ headline: [], behind: [], atRisk: null, classesToday: null, fees: null, aiCost: null, extras: null });
  });
});

describe('school dashboard', () => {
  it('reads kpis, classes and the accuracy trend', () => {
    const d = normaliseDashboard({ kpis: { students: 420, accuracy_7d: 0.68, nested: { a: 1 }, open_flags: null }, sections: [{ label: '6-A', sessions: 12, accuracy: 0.7, coverage: 45 }, {}], trend: [{ day: '2026-01-10', accuracy: 0.6 }, { date: 'Mon', accuracy: null }], campus: 'Main' });
    expect(d.kpis).toEqual([{ key: 'students', value: 420 }, { key: 'accuracy_7d', value: 0.68 }, { key: 'open_flags', value: null }]);
    expect(d.sections).toEqual([{ label: '6-A', sessions: 12, accuracy: 0.7, coverage: 0.45 }, { label: 'Class', sessions: null, accuracy: null, coverage: null }]);
    expect(d.trend[0].value).toBe(0.6); expect(d.trend[0].label).toMatch(/10/); expect(d.trend[1]).toEqual({ label: 'Mon', value: null });
    expect(d.extras).toEqual({ campus: 'Main' });
    expect(normaliseDashboard(null)).toEqual({ kpis: [], sections: [], trend: [], extras: null });
  });
  it('labels and formats kpis', () => {
    expect(kpiDisplay('accuracy_7d', 0.684)).toEqual({ label: 'Class accuracy, last 7 days', value: '68%' });
    expect(kpiDisplay('worksheets_pct', 82)).toEqual({ label: 'Worksheets handed in', value: '82%' });
    expect(kpiDisplay('students', 1420).value).toBe((1420).toLocaleString('en-IN'));
    expect(kpiDisplay('ai_cost_inr', 1234.6).value).toMatch(/^₹/);
    expect(kpiDisplay('something_new', null)).toEqual({ label: 'Something new', value: '—' });
    expect(kpiDisplay('note', 'fine').value).toBe('fine');
  });
  it('shortDay leaves non-dates alone', () => { expect(shortDay('W03')).toBe('W03'); expect(shortDay('')).toBe(''); });
  it('extras returns only unknown keys', () => {
    expect(extras({ a: 1, b: 2 }, ['a'])).toEqual({ b: 2 }); expect(extras({ a: 1 }, ['a'])).toBeNull(); expect(extras([1, 2], [])).toBeNull(); expect(extras(null, [])).toBeNull();
  });
});

describe('group benchmarking', () => {
  const b = (name: string, p: Partial<Parameters<typeof groupSeries>[0][number]> = {}) => ({ name, enabled: true, classrooms: 10, students: 400, syllabus_pace: 0.9, accuracy: 0.7, attendance: 0.93, ai_cost_inr: 2000, sessions_30d: 250, ...p });
  it('compares only campuses that are switched on, and guards divisions', () => {
    const s = groupSeries([b('Main'), b('North', { enabled: false }), b('East', { students: 0, classrooms: 0, syllabus_pace: null, accuracy: 64 })]);
    expect(s.pace).toEqual([{ label: 'Main', value: 0.9 }, { label: 'East', value: null }]);
    expect(s.accuracy.map((x) => x.value)).toEqual([0.7, 0.64]);
    expect(s.costPerStudent).toEqual([{ label: 'Main', value: 5 }, { label: 'East', value: null }]);
    expect(s.sessionsPerClassroom).toEqual([{ label: 'Main', value: 25 }, { label: 'East', value: null }]);
    expect(groupSeries([]).pace).toEqual([]);
  });
});
