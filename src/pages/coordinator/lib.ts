// Small pure helpers for the Coordinator OS pages.
import type { CoverageStatus } from '../../shared/plan/coverage';

export const SUBJECTS = ['Mathematics', 'Science', 'English', 'Social Science', 'Hindi', 'Telugu'];
export const TERMS = ['Term 1', 'Term 2', 'Periodic Test 1', 'Periodic Test 2', 'Half-yearly', 'Annual'];

/** Move `id` one step up (-1) or down (+1). Out-of-range moves return the same order. */
export function moveStep(order: string[], id: string, dir: -1 | 1): string[] {
  const i = order.indexOf(id); const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const o = [...order]; [o[i], o[j]] = [o[j], o[i]]; return o;
}
/** Drag-and-drop: put `id` where `before` is (or at the end when `before` is null). */
export function moveBefore(order: string[], id: string, before: string | null): string[] {
  if (id === before || !order.includes(id)) return order;
  const o = order.filter((x) => x !== id);
  const at = before ? o.indexOf(before) : -1;
  if (at < 0) o.push(id); else o.splice(at, 0, id);
  return o;
}
export const STATUS_TONE: Record<CoverageStatus, string> = { 'at-risk': 'red', behind: 'amber', 'on-track': 'green', ahead: 'blue', upcoming: '' };
export const PLAN_STATUS_LABEL: Record<string, string> = { draft: 'Draft', proposed: 'Waiting for approval', approved: 'Approved', superseded: 'Replaced' };
/** `<input type="datetime-local">` value for a Date/ISO string (local time). */
export function toLocalInput(v: string | null | undefined): string {
  if (!v) return ''; const d = new Date(v); if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const addMinutesIso = (iso: string, mins: number) => new Date(new Date(iso).getTime() + mins * 60_000).toISOString();
export const todayIso = () => new Date().toISOString().slice(0, 10);
/** Percent mix editor: normalise to whole numbers that sum to 100 (largest remainder). Empty/zero → even split. */
export function normaliseMix<K extends string>(mix: Record<K, number>): Record<K, number> {
  const keys = Object.keys(mix) as K[]; const sum = keys.reduce((s, k) => s + Math.max(0, mix[k] || 0), 0);
  const raw = keys.map((k) => (sum > 0 ? (Math.max(0, mix[k] || 0) * 100) / sum : 100 / keys.length));
  const fl = raw.map(Math.floor); let rest = 100 - fl.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - fl[i], i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (rest > 0) { fl[i]++; rest--; } });
  return Object.fromEntries(keys.map((k, i) => [k, fl[i]])) as Record<K, number>;
}
