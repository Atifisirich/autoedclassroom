import { describe, expect, it } from 'vitest';
import {
  CAMERA_MODES, PLANS, PURPOSES, billingCheck, cacheShare, classroomDaily, consentCounts, costAlert, dayAlerts, deletionWarning, grantProblems, granted, inspectionSections,
  missingConsents, planName, purposesNeeded, rupees, safeFile, thisMonth, type ConsentRow,
} from './lib';

describe('AI cost alerts', () => {
  it('month total against the limit: amber from 80%, red at the limit', () => {
    expect(costAlert(1000, 5000)).toMatchObject({ state: 'ok', share: 0.2 });
    expect(costAlert(3999, 5000).state).toBe('ok');
    expect(costAlert(4000, 5000).state).toBe('near');
    expect(costAlert(5000, 5000).state).toBe('over');
    expect(costAlert(7500, 5000)).toMatchObject({ state: 'over', share: 1.5 });
  });
  it('no limit set is its own state, never an alarm', () => {
    expect(costAlert(900, 0)).toEqual({ state: 'none', share: null, label: 'No monthly limit set' });
    expect(costAlert(900, NaN).state).toBe('none');
  });
  const days = [{ day: '2026-01-05', cost_inr: 100, alert: false }, { day: '2026-01-06', cost_inr: 0, alert: false }, { day: '2026-01-07', cost_inr: 300, alert: false }, { day: '2026-01-08', cost_inr: 20, alert: true }];
  const rooms = [
    { classroom_id: 'c1', label: '6-A', cost_inr: 90, per_student_inr: 3, over_limit: false },
    { classroom_id: 'c2', label: '6-B', cost_inr: 330, per_student_inr: 11, over_limit: false },
    { classroom_id: 'c3', label: '7-A', cost_inr: 30, per_student_inr: 1, over_limit: true },
  ];
  it('per classroom per day = month total over days with AI use; flagged only by the server (over its share of the monthly limit)', () => {
    const out = classroomDaily(rooms, days);
    expect(out.map((r) => r.label)).toEqual(['6-B', '6-A', '7-A']); // costliest first
    expect(out.map((r) => r.perDay)).toEqual([110, 30, 10]);
    expect(out.map((r) => r.alert)).toEqual([false, false, true]);
  });
  it('no days → no division by zero', () => {
    expect(classroomDaily(rooms, days).map((r) => r.alert)).toEqual([false, false, true]);
    expect(classroomDaily(rooms, []).map((r) => r.perDay)).toEqual([330, 90, 30]);
    expect(classroomDaily([], days)).toEqual([]);
  });
  it('a campus day crosses the alert when its total is above the daily alert, or when the server says so', () => {
    expect(dayAlerts(days, 100).map((d) => d.crossed)).toEqual([false, false, true, true]);
    expect(dayAlerts(days, 0).map((d) => d.crossed)).toEqual([false, false, false, true]);
  });
  it('cache share is cached calls over all calls', () => {
    expect(cacheShare([{ calls: 80, cached: 20 }, { calls: 20, cached: 5 }])).toBe(0.25);
    expect(cacheShare([{ calls: 4, cached: 9 }])).toBe(1);
    expect(cacheShare([])).toBeNull(); expect(cacheShare([{ calls: 0, cached: 0 }])).toBeNull();
  });
  it('formats months and paise', () => {
    expect(thisMonth(new Date(2026, 0, 31))).toBe('2026-01'); expect(thisMonth(new Date(2026, 10, 1))).toBe('2026-11');
    expect(rupees(14900)).toBe('₹149'); expect(rupees(29950)).toBe('₹299.5'); expect(rupees(null)).toBe('—');
  });
});

describe('plans and billing', () => {
  it('has the two plans at their list price', () => {
    expect(PLANS.map((p) => [p.id, p.name, rupees(p.paise)])).toEqual([['co_teacher', 'Co-Teacher', '₹149'], ['classroom', 'Classroom AI', '₹299']]);
    expect(planName('classroom')).toBe('Classroom AI'); expect(planName('pilot_plan')).toBe('Pilot plan');
  });
  it('checks that the bill lines add up to the total', () => {
    const bill = { lines: [{ students: 400, unit_paise: 29900, amount_paise: 11960000 }, { students: 100, unit_paise: 14900, amount_paise: 1490000 }], addons: [{ amount_paise: 50000 }], total_paise: 13500000 };
    expect(billingCheck(bill)).toEqual({ plan: 13450000, addons: 50000, sum: 13500000, matches: true });
    expect(billingCheck({ ...bill, total_paise: 15930000 }).matches).toBe(false);
    expect(billingCheck({ lines: [], addons: [], total_paise: 0 })).toEqual({ plan: 0, addons: 0, sum: 0, matches: true });
  });
});

describe('camera and consent', () => {
  it('camera is off by default and every other mode says consent is needed', () => {
    expect(CAMERA_MODES[0]).toMatchObject({ id: 'off' }); expect(CAMERA_MODES[0].note).toMatch(/Default/);
    expect(CAMERA_MODES.map((m) => m.id)).toEqual(['off', 'attendance_exams', 'row_attention', 'student_attention']);
    for (const m of CAMERA_MODES.slice(1)) expect(m.note).toMatch(/consent/i);
    expect(CAMERA_MODES[3].note).toMatch(/never for ranking or discipline/);
  });
  it('lists the consents each camera mode relies on', () => {
    expect(purposesNeeded({ camera_mode: 'off' })).toEqual(['classroom_ai']);
    expect(purposesNeeded({ camera_mode: 'attendance_exams' })).toEqual(['classroom_ai', 'camera_attendance', 'exam_camera']);
    expect(purposesNeeded({ camera_mode: 'row_attention' })).toContain('camera_row_attention');
    expect(purposesNeeded({ camera_mode: 'student_attention', whatsapp_live: true })).toEqual(['classroom_ai', 'camera_attendance', 'exam_camera', 'camera_student_attention', 'parent_whatsapp']);
    for (const p of purposesNeeded({ camera_mode: 'student_attention', whatsapp_live: true })) expect(PURPOSES).toContain(p);
  });
  const rows: ConsentRow[] = [
    { student_id: 's1', name: 'Asha', consents: { classroom_ai: { granted: true }, exam_camera: { granted: true }, camera_attendance: { granted: true } } },
    { student_id: 's2', name: 'Ravi', consents: { classroom_ai: { granted: true }, exam_camera: { granted: false } } },
    { student_id: 's3', name: 'Meena', consents: null },
  ];
  it('a withdrawn or absent record is not consent', () => {
    expect(granted(rows[0], 'exam_camera')).toBe(true); expect(granted(rows[1], 'exam_camera')).toBe(false); expect(granted(rows[2], 'classroom_ai')).toBe(false);
  });
  it('counts consents per purpose', () => {
    const c = consentCounts(rows);
    expect(c.classroom_ai).toBe(2); expect(c.exam_camera).toBe(1); expect(c.home_tutor).toBe(0);
    expect(Object.keys(c)).toEqual([...PURPOSES]);
  });
  it('names the children whose consent is missing for what the campus has switched on', () => {
    expect(missingConsents(rows, purposesNeeded({ camera_mode: 'attendance_exams' }))).toEqual([
      { purpose: 'classroom_ai', missing: ['Meena'] }, { purpose: 'camera_attendance', missing: ['Ravi', 'Meena'] }, { purpose: 'exam_camera', missing: ['Ravi', 'Meena'] }]);
    expect(missingConsents([rows[0]], ['classroom_ai', 'exam_camera'])).toEqual([]);
    expect(missingConsents([], ['classroom_ai'])).toEqual([]);
  });
});

describe('roles and privacy', () => {
  it('validates a role grant before it is sent', () => {
    expect(grantProblems({ email: 'not-an-email', role: 'mentor' })).toMatch(/email/);
    expect(grantProblems({ email: 'a@school.in', role: 'wizard' })).toMatch(/role/);
    expect(grantProblems({ email: 'a@school.in', role: 'mentor' })).toMatch(/class/);
    expect(grantProblems({ email: 'a@school.in', role: 'mentor', section: 's1' })).toBeNull();
    expect(grantProblems({ email: 'p@home.in', role: 'parent', section: 's1' })).toMatch(/student/);
    expect(grantProblems({ email: 'p@home.in', role: 'parent', student: 'st1' })).toBeNull();
    expect(grantProblems({ email: ' head@school.in ', role: 'principal' })).toBeNull();
  });
  it('the deletion warning names the child and says it cannot be undone', () => {
    const w = deletionWarning('Asha Rao');
    expect(w).toMatch(/Asha Rao/); expect(w).toMatch(/cannot be undone/); expect(w).toMatch(/exam answers/);
  });
  it('makes safe file names', () => { expect(safeFile('Asha Rao (6-A)')).toBe('asha-rao-6-a'); expect(safeFile('—')).toBe('file'); });
});

describe('inspection file shaping', () => {
  it('orders known sections the way an inspector reads them and drops nothing', () => {
    const { meta, sections } = inspectionSections({
      generated_at: '2026-01-12', ai_policy: { human_in_loop: true }, consent: { recorded: 118 }, lessons_checked: [{ title: 'Fractions' }], zebra_extra: { a: 1 },
      assessments: [{ title: 'PT1' }], syllabus_coverage: [{ subject: 'Maths' }], staff: [{ name: 'Mr Rao' }], school: { name: 'AutoEd Public School' }, students: 420, note: null,
    });
    expect(meta).toEqual({ generated_at: '2026-01-12', students: 420, note: null });
    expect(sections.map((s) => s.key)).toEqual(['school', 'staff', 'syllabus_coverage', 'assessments', 'lessons_checked', 'consent', 'ai_policy', 'zebra_extra']);
    expect(sections.map((s) => s.title)).toEqual(['School details', 'Staff and mentors', 'Syllabus coverage by class and subject', 'Assessments held', 'Lesson checking records', 'Safety and consent records', 'AI usage policy', 'Zebra extra']);
  });
  it('two keys that fall under one heading stay distinguishable', () => {
    const { sections } = inspectionSections({ exams: [1], assessment_calendar: [2] });
    expect(sections.map((s) => s.title)).toEqual(['Assessments held', 'Assessments held — Assessment calendar']);
  });
  it('handles empty and unexpected reports', () => {
    expect(inspectionSections(null)).toEqual({ meta: {}, sections: [] });
    expect(inspectionSections({})).toEqual({ meta: {}, sections: [] });
    expect(inspectionSections([1, 2]).sections).toEqual([{ key: 'report', title: 'Report', value: [1, 2], order: 0 }]);
    expect(inspectionSections('text').sections[0].value).toBe('text');
  });
});

import { classroomProblems } from './lib';
describe('classroomProblems', () => {
  it('needs a section when creating, a name and a grade 1-12', () => {
    expect(classroomProblems({ creating: true, section: '', label: '8B', grade: 8 })).toMatch(/section/);
    expect(classroomProblems({ creating: false, section: '', label: ' ', grade: 8 })).toMatch(/name/);
    expect(classroomProblems({ creating: false, section: '', label: '8B', grade: 13 })).toMatch(/Grade/);
    expect(classroomProblems({ creating: true, section: 's1', label: '8B', grade: 8 })).toBeNull();
  });
});
