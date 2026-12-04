// Pure rules for the classroom camera. Nothing here touches the camera, the network or the database.
// Product rules: off by default, consent first, on-device only, only counts and flags leave the device.
export type CameraKind = 'attendance' | 'row_attention' | 'student_attention';
export type CameraSetting = 'off' | 'attendance_exams' | 'row_attention' | 'student_attention';

export const PURPOSE: Record<CameraKind, string> = { attendance: 'camera_attendance', row_attention: 'camera_row_attention', student_attention: 'camera_student_attention' };
export const KIND_LABEL: Record<CameraKind, string> = { attendance: 'Count who is here', row_attention: 'Row attention', student_attention: 'Student attention' };

/** Which camera modes the school setting allows. A stricter setting includes the milder modes. */
export function allowedKinds(setting: CameraSetting | undefined | null): CameraKind[] {
  switch (setting) {
    case 'attendance_exams': return ['attendance'];
    case 'row_attention': return ['attendance', 'row_attention'];
    case 'student_attention': return ['attendance', 'row_attention', 'student_attention'];
    default: return [];
  }
}

export interface ConsentRow { student_id: string; name: string; consents: Record<string, { granted: boolean }> }
const has = (r: ConsentRow, purpose: string) => r.consents?.[purpose]?.granted === true;

export interface ConsentGate { allowed: boolean; missing: string[]; consenting: ConsentRow[]; reason?: string }
/**
 * Room-wide modes (attendance, row attention) see the whole room, so they start only when EVERY student in the
 * class has consented. Student attention follows individual students, so it needs at least one consenting
 * student and only ever follows the consenting ones.
 */
export function consentGate(kind: CameraKind, setting: CameraSetting | undefined | null, rows: ConsentRow[]): ConsentGate {
  const purpose = PURPOSE[kind];
  const consenting = rows.filter((r) => has(r, purpose));
  const missing = rows.filter((r) => !has(r, purpose)).map((r) => r.name);
  if (!allowedKinds(setting).includes(kind)) return { allowed: false, missing, consenting, reason: 'The school has not switched this camera mode on.' };
  if (rows.length === 0) return { allowed: false, missing, consenting, reason: 'The class list is not available, so consent cannot be checked.' };
  if (kind === 'student_attention') {
    return consenting.length ? { allowed: true, missing, consenting } : { allowed: false, missing, consenting, reason: 'No student has consent for this yet.' };
  }
  return missing.length === 0 ? { allowed: true, missing, consenting } : { allowed: false, missing, consenting, reason: `${missing.length} student${missing.length === 1 ? ' has' : 's have'} no consent yet.` };
}

/** A detected face, in the 0..1 coordinates of the frame. */
export interface Face { x: number; y: number; w: number; h: number; eyes?: [number, number][]; nose?: [number, number] | null; mouth?: [number, number] | null }

/** Roughly facing the front: when landmarks exist the nose sits between the eyes. Without landmarks a visible face counts. */
export function isFacingForward(f: Face): boolean {
  if (!f.eyes || f.eyes.length < 2 || !f.nose) return true;
  const [a, b] = f.eyes[0][0] <= f.eyes[1][0] ? [f.eyes[0], f.eyes[1]] : [f.eyes[1], f.eyes[0]];
  const span = b[0] - a[0];
  if (span <= 0) return false;
  const t = (f.nose[0] - a[0]) / span; // 0 = at left eye, 1 = at right eye
  const eyeY = (a[1] + b[1]) / 2;
  const looksDown = f.nose[1] - eyeY > span * 1.6; // head dropped (writing / sleeping)
  return t > 0.2 && t < 0.8 && !looksDown;
}

export interface RowReading { row: number; present: number; attentive: number }
/** Split faces into rows by vertical position (row 1 = front of the room = bottom of the picture when `frontAtBottom`). */
export function splitRows(faces: Face[], rowCount: number, frontAtBottom = true): RowReading[] {
  const n = Math.max(1, Math.min(20, Math.floor(rowCount) || 1));
  const out: RowReading[] = Array.from({ length: n }, (_, i) => ({ row: i + 1, present: 0, attentive: 0 }));
  for (const f of faces) {
    const cy = Math.max(0, Math.min(0.9999, f.y + f.h / 2));
    const band = Math.floor(cy * n);
    const idx = frontAtBottom ? n - 1 - band : band;
    out[idx].present += 1;
    if (isFacingForward(f)) out[idx].attentive += 1;
  }
  return out;
}

export function totals(rows: RowReading[]): { present: number; attentive: number } {
  return rows.reduce((a, r) => ({ present: a.present + r.present, attentive: a.attentive + r.attentive }), { present: 0, attentive: 0 });
}

/** Median of the last readings, so one blurry frame does not change the headcount. */
export function steadyCount(history: number[], window = 5): number {
  const h = history.slice(-window).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!h.length) return 0;
  const m = h.length >> 1;
  return h.length % 2 ? h[m] : Math.round((h[m - 1] + h[m]) / 2);
}

export const attentionRatio = (attentive: number, present: number) => (present > 0 ? Math.max(0, Math.min(1, attentive / present)) : 0);

/** A low-attention flag needs a sustained dip, not one glance away: at least `need` of the last `window` readings below `threshold`. */
export function lowAttention(ratios: number[], threshold = 0.5, window = 6, need = 4): boolean {
  const w = ratios.slice(-window);
  if (w.length < need) return false;
  return w.filter((r) => r < threshold).length >= need;
}

/** Head-count against the class size, in plain words for the mentor. */
export function attendanceNote(present: number, enrolled: number): string {
  if (enrolled <= 0) return `${present} in the room`;
  if (present > enrolled) return `${present} counted, more than the ${enrolled} on the list. Please check.`;
  const away = enrolled - present;
  return away === 0 ? `All ${enrolled} are here.` : `${present} of ${enrolled} here. ${away} not seen.`;
}

/** Validate a hand-typed headcount (used when the panel cannot count by itself). */
export function parseHeadcount(text: string, enrolled: number): number | null {
  const n = Number(text.trim());
  if (!/^\d{1,3}$/.test(text.trim()) || !Number.isFinite(n)) return null;
  return n <= Math.max(enrolled * 2, 1) ? n : null;
}

/** How often to look (ms). Slow on purpose: counting needs a glance every few seconds, not video. */
export const SAMPLE_MS: Record<CameraKind, number> = { attendance: 4000, row_attention: 5000, student_attention: 5000 };
/** How often to send a result (ms). */
export const REPORT_MS: Record<CameraKind, number> = { attendance: 30_000, row_attention: 60_000, student_attention: 60_000 };
