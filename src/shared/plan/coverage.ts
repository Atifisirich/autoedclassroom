// Live coverage rules: planned vs taught vs understood → status. The SQL function classroom._coverage_calc mirrors this.
import { weekOf, type Iso, type PlanItem } from './planner.ts';

export type CoverageStatus = 'ahead' | 'on-track' | 'behind' | 'at-risk' | 'upcoming';
export interface CoverageInput {
  /** Periods the approved plan wanted done by today. null = no approved plan. */
  plannedToDate: number | null;
  taught: number;
  /** Average mastery of the children on this chapter, 0..1, null when nobody has been assessed. */
  understood: number | null;
}
export const LOW_UNDERSTOOD = 0.4;     // taught but fewer than 40% understood → at risk
export const SHAKY_UNDERSTOOD = 0.55;  // below 55% → behind
export const AT_RISK_LAG = 3;          // periods

export function coverageStatus(c: CoverageInput): CoverageStatus {
  const { plannedToDate: p, taught, understood } = c;
  if (taught > 0 && understood != null && understood < LOW_UNDERSTOOD) return 'at-risk';
  if (p == null) return understood != null && taught > 0 && understood < SHAKY_UNDERSTOOD ? 'behind' : taught > 0 ? 'on-track' : 'upcoming';
  const lag = p - taught;
  if (lag >= AT_RISK_LAG) return 'at-risk';
  if (lag >= 1) return 'behind';
  if (taught > 0 && understood != null && understood < SHAKY_UNDERSTOOD) return 'behind';
  if (p === 0 && taught === 0) return 'upcoming';
  if (taught > p && (understood == null || understood >= 0.6)) return 'ahead';
  return 'on-track';
}
export const STATUS_RANK: Record<CoverageStatus, number> = { 'at-risk': 0, behind: 1, 'on-track': 2, ahead: 3, upcoming: 4 };
export const STATUS_LABEL: Record<CoverageStatus, string> = { 'at-risk': 'At risk', behind: 'Behind', 'on-track': 'On track', ahead: 'Ahead', upcoming: 'Not due yet' };
export const needsAttention = (s: CoverageStatus) => s === 'at-risk' || s === 'behind';

/** Periods the plan wanted done per chapter by `today`: every item in earlier weeks, plus the share of this week already passed. */
export function plannedToDate(items: PlanItem[], start: Iso, today: Iso): Record<string, number> {
  const w = weekOf(today, start); const out: Record<string, number> = {};
  for (const it of items) {
    if (!it.node_id || (it.status !== 'planned' && it.status !== 'catchup')) continue;
    if (it.week < w) out[it.node_id] = (out[it.node_id] ?? 0) + it.periods;
  }
  return out;
}

export interface ChapterCoverage { node_id: string; name: string; planned_to_date: number | null; planned_total: number; taught: number; understood: number | null; status: CoverageStatus }
/** Alerts: chapters needing attention, worst first, with a plain sentence for the Coordinator and Principal. */
export function lagAlerts(rows: (ChapterCoverage & { section?: string; subject?: string })[]): { node_id: string; section: string; subject: string; text: string; status: CoverageStatus }[] {
  return rows.filter((r) => needsAttention(r.status)).sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])
    .map((r) => {
      const lag = r.planned_to_date != null ? r.planned_to_date - r.taught : 0;
      const why = [lag > 0 ? `${lag} period${lag === 1 ? '' : 's'} behind plan` : '', r.understood != null && r.understood < SHAKY_UNDERSTOOD ? `understood by only ${Math.round(r.understood * 100)}%` : ''].filter(Boolean).join(', ');
      return { node_id: r.node_id, section: r.section ?? '', subject: r.subject ?? '', status: r.status, text: `${r.section ? r.section + ': ' : ''}${r.name} — ${why || STATUS_LABEL[r.status]}` };
    });
}
