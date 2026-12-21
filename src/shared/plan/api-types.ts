// Wire types for the Coordinator OS RPCs and edge actions (see migrations 020-022 and actions/plan.ts).
import type { CalendarEntry, PlanChapter, PlanItem, PlanResult } from './planner';
import type { Bloom, Level, PaperItem, Slot, Variant, SchemeRow } from './exam';
import type { CoverageStatus } from './coverage';

export interface PlanInputs { section_id: string; org_id: string; branch_id: string | null; label: string; grade: number; board: string; subject: string; periods_per_week: number | null; timetable_days: number[]; calendar: (CalendarEntry & { id: string; source: 'classroom' | 'school' })[]; academic_year: { name: string; starts_on: string; ends_on: string } | null; chapters: PlanChapter[]; taught: Record<string, number>; plans: TermPlanRow[] }
export interface TermPlanRow { id: string; org_id: string; section_id: string; subject: string; academic_year: string; term: string; start_date: string; end_date: string; items: PlanItem[]; params: Record<string, any>; status: 'draft' | 'proposed' | 'approved' | 'superseded'; version: number; approved_at: string | null; updated_at: string }
export interface SchoolCalendarRow { id: string; org_id: string; branch_id: string | null; section_id: string | null; kind: CalendarEntry['kind']; title: string; starts_on: string; ends_on: string }
export interface PlanGenerateResult extends PlanResult { summaries: Record<number, string>; provider: string; note?: string; plan_id: string | null; periodsPerWeek: number }

export interface CoverageChapter { node_id: string; name: string; seq: number; planned_to_date: number | null; planned_total: number; taught: number; understood: number | null; students: number; status: CoverageStatus }
export interface CoverageSubject { subject: string; plan_id: string | null; plan_status: string | null; week: number | null; chapters: CoverageChapter[] }
export interface CoverageSnapshot { section_id: string; label: string; as_of: string; subjects: CoverageSubject[] }
export interface CoverageAlert { section_id: string; section: string; branch_id: string | null; subject: string; node_id: string; chapter: string; status: CoverageStatus; lag: number; understood: number | null; plan_id: string | null }

export interface QualityRow { section_id: string; teacher_id: string; section: string; subject: string | null; script_id: string | null; title: string | null; node_id: string | null; shared: boolean; sessions: number; last_session: string | null; lost_rate: number | null; lost_students: number; open_flags: number; flagged_answers: number; complaints: number; facilitator_notes: number; paused: boolean }
export interface QualitySample { session_id: string; section: string; subject: string | null; title: string | null; script_id: string | null; date: string; lost: number; reviewed: boolean }
export interface QualityNote { id: string; section_id: string | null; script_id: string | null; session_id: string | null; kind: 'parent_complaint' | 'facilitator_note' | 'review'; note: string; status: string; created_at: string }
export interface LessonPause { id: string; script_id: string; title: string; section_id: string | null; swap_script_id: string | null; swap_title: string | null; reason: string | null; paused_at: string }

export interface ExamGenerateInput {
  section_ids: string[]; node_ids: string[]; total_marks: number; title?: string; term?: string; duration_min?: number;
  difficulty?: Partial<Record<Level, number>>; bloom?: Partial<Record<Bloom, number>>; types?: Record<string, number>; chapter_weights?: Record<string, number>;
  starts_at?: string | null; ends_at?: string | null; release_at?: string | null; results_release_at?: string | null;
  save?: boolean; allow_short?: boolean; seed?: number;
}
export interface ExamGenerateResult { stats: Record<string, any>; shortfall: { marks: number; slots: Slot[] }; generated: number; fromBank: number; provider: string; note?: string; items: PaperItem[]; variants: Variant[]; scheme: SchemeRow[]; blueprint: Slot[]; seed: number; exam_ids?: string[] }
export interface ExamPlan { id: string; title: string; subject: string; status: string; review_status: 'none' | 'pending' | 'approved' | 'rejected'; review_note: string | null; reviewed_at: string | null; created_by: string | null; starts_at: string | null; ends_at: string | null; release_at: string | null; results_release_at: string | null; results_auto: boolean; duration_min: number; syllabus: { node_id: string; name: string }[]; blueprint: any; marking_scheme: SchemeRow[] | null; variants: Variant[]; meta: Record<string, any>; questions: any[]; moderation: { open: number; done: number } }
export interface ModerationItem { id: string; exam_session_id: string; question_id: string; student: string; question: string | null; rubric: any; answer: any; ai_marks: number | null; max_marks: number; feedback: string | null; status: 'open' | 'confirmed' | 'changed'; moderator_marks: number | null }
export interface ExamsMonth { month: string; exams: { id: string; title: string; subject: string; section: string; starts_at: string; status: string; review_status: string }[]; drafts_waiting: number }
