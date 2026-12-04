import { describe, expect, it } from 'vitest';
import { allowedKinds, attendanceNote, attentionRatio, consentGate, isFacingForward, lowAttention, parseHeadcount, splitRows, steadyCount, totals, type ConsentRow, type Face } from './logic';
import { resolveAvatarMode, selectableAvatarModes, stubProvider, type PhotorealProvider } from '../avatar/photoreal';

const row = (id: string, ...granted: string[]): ConsentRow => ({ student_id: id, name: id, consents: Object.fromEntries(granted.map((g) => [g, { granted: true }])) });
const face = (cy: number, extra: Partial<Face> = {}): Face => ({ x: 0.1, y: cy - 0.05, w: 0.1, h: 0.1, ...extra });

describe('camera modes', () => {
  it('off allows nothing; stricter settings include milder modes', () => {
    expect(allowedKinds('off')).toEqual([]);
    expect(allowedKinds(undefined)).toEqual([]);
    expect(allowedKinds('attendance_exams')).toEqual(['attendance']);
    expect(allowedKinds('student_attention')).toHaveLength(3);
  });
});

describe('consent gate', () => {
  it('blocks when the school setting is off', () => {
    expect(consentGate('attendance', 'off', [row('a', 'camera_attendance')]).allowed).toBe(false);
  });
  it('room-wide modes need every student', () => {
    const g = consentGate('attendance', 'attendance_exams', [row('a', 'camera_attendance'), row('b')]);
    expect(g.allowed).toBe(false); expect(g.missing).toEqual(['b']);
    expect(consentGate('attendance', 'attendance_exams', [row('a', 'camera_attendance'), row('b', 'camera_attendance')]).allowed).toBe(true);
  });
  it('a consent for another purpose does not count', () => {
    expect(consentGate('row_attention', 'row_attention', [row('a', 'camera_attendance')]).allowed).toBe(false);
  });
  it('student attention follows only consenting students', () => {
    const g = consentGate('student_attention', 'student_attention', [row('a', 'camera_student_attention'), row('b')]);
    expect(g.allowed).toBe(true); expect(g.consenting.map((r) => r.student_id)).toEqual(['a']);
    expect(consentGate('student_attention', 'student_attention', [row('b')]).allowed).toBe(false);
  });
  it('an empty class list never starts the camera', () => {
    expect(consentGate('attendance', 'attendance_exams', []).allowed).toBe(false);
  });
  it('a mode above the setting is refused', () => {
    expect(consentGate('student_attention', 'row_attention', [row('a', 'camera_student_attention')]).allowed).toBe(false);
  });
});

describe('face logic', () => {
  it('facing forward uses the nose between the eyes', () => {
    expect(isFacingForward(face(0.5))).toBe(true);
    expect(isFacingForward(face(0.5, { eyes: [[0.1, 0.4], [0.2, 0.4]], nose: [0.15, 0.45] }))).toBe(true);
    expect(isFacingForward(face(0.5, { eyes: [[0.1, 0.4], [0.2, 0.4]], nose: [0.24, 0.45] }))).toBe(false);
    expect(isFacingForward(face(0.5, { eyes: [[0.1, 0.4], [0.2, 0.4]], nose: [0.15, 0.7] }))).toBe(false);
  });
  it('splits faces into rows, front row at the bottom', () => {
    const r = splitRows([face(0.9), face(0.85), face(0.1)], 2);
    expect(r[0]).toMatchObject({ row: 1, present: 2 }); expect(r[1]).toMatchObject({ row: 2, present: 1 });
    expect(totals(r)).toEqual({ present: 3, attentive: 3 });
  });
  it('handles faces at the frame edge and silly row counts', () => {
    expect(splitRows([face(1.2)], 3)[0].present).toBe(1);
    expect(splitRows([], 0)).toHaveLength(1);
  });
  it('steady count is the median of recent readings', () => {
    expect(steadyCount([20, 20, 3, 20, 21])).toBe(20);
    expect(steadyCount([])).toBe(0);
  });
  it('low attention needs a sustained dip', () => {
    expect(lowAttention([0.2, 0.2])).toBe(false);
    expect(lowAttention([0.9, 0.2, 0.3, 0.4, 0.1, 0.2])).toBe(true);
    expect(lowAttention([0.9, 0.9, 0.9, 0.2, 0.9, 0.9])).toBe(false);
    expect(attentionRatio(3, 0)).toBe(0);
  });
  it('words for the mentor and typed counts', () => {
    expect(attendanceNote(18, 20)).toMatch(/2 not seen/);
    expect(attendanceNote(20, 20)).toMatch(/All 20/);
    expect(attendanceNote(25, 20)).toMatch(/check/);
    expect(parseHeadcount('18', 20)).toBe(18);
    expect(parseHeadcount('abc', 20)).toBeNull();
    expect(parseHeadcount('-3', 20)).toBeNull();
    expect(parseHeadcount('500', 20)).toBeNull();
  });
});

describe('photoreal avatar mode', () => {
  const ok: PhotorealProvider = { id: 'x', label: 'x', available: () => true, open: () => Promise.reject(new Error('n/a')) };
  it('is not selectable without the add-on', () => {
    expect(selectableAvatarModes(false)).toEqual(['local3d']);
    expect(selectableAvatarModes(true)).toEqual(['local3d', 'photoreal']);
  });
  it('uses 3D unless add-on, choice and a working provider all line up', () => {
    expect(resolveAvatarMode({ photorealAddon: false, providerChoice: 'photoreal', provider: ok })).toBe('local3d');
    expect(resolveAvatarMode({ photorealAddon: true, providerChoice: 'local3d', provider: ok })).toBe('local3d');
    expect(resolveAvatarMode({ photorealAddon: true, providerChoice: 'photoreal', provider: stubProvider })).toBe('local3d');
    expect(resolveAvatarMode({ photorealAddon: true, providerChoice: 'photoreal', provider: ok, failed: true })).toBe('local3d');
    expect(resolveAvatarMode({ photorealAddon: true, providerChoice: 'photoreal', provider: ok })).toBe('photoreal');
  });
});
