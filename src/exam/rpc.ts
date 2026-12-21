// The real server calls for the exam (kept apart from session.ts so the state machine stays testable without Supabase).
import { fn, rpc } from '../lib/supabase';
import type { ExamApi } from './session';
import type { ControlState, ExamPolicy, PaperPayload } from './types';
import type { SimilarityPair } from './signals';

export const examApi: ExamApi = {
  policy: (examId) => rpc<ExamPolicy>('exam_policy', { p_exam: examId }),
  start: (examId) => rpc<PaperPayload>('exam_start', { p_exam: examId }),
  serverTime: async () => (await rpc<{ server_now_ms: number }>('server_time')).server_now_ms,
  log: (sessionId, events, state) => rpc<ControlState>('proctor_log', { p_exam_session: sessionId, p_events: events, p_state: state }),
  save: async (sessionId, answers) => { await rpc('exam_save', { p_exam_session: sessionId, p_answers: answers }); },
  submit: (p) => fn<{ submitted: boolean }>('exam_submit', p),
};

export interface BoardStudent {
  student_id: string; name: string; exam_session_id: string | null; status: string; seat: string | null; deadline: string | null; deadline_ms: number | null;
  paused: boolean; extra_minutes: number; last_seen_ms_ago: number | null; live: { locked?: boolean; secure?: boolean; practice?: boolean; face?: string; answered?: number; online?: boolean };
  counts: Record<string, number>;
}
export interface BoardData { server_now_ms: number; exam_status: string; students: BoardStudent[] }

export const staffExamApi = {
  summary: (examId: string) => rpc<BoardData>('proctor_summary', { p_exam: examId }),
  events: (examSessionId: string) => rpc<{ kind: string; at: string; detail: Record<string, any> }[]>('proctor_events_for', { p_exam_session: examSessionId, p_limit: 400 }),
  pause: (examSessionId: string, paused: boolean, reason?: string) => rpc<{ paused: boolean; deadline: string }>('exam_pause', { p_exam_session: examSessionId, p_paused: paused, p_reason: reason ?? null }),
  extend: (examSessionId: string, minutes: number, reason?: string) => rpc<{ deadline: string; extra_minutes: number }>('exam_extend', { p_exam_session: examSessionId, p_minutes: minutes, p_reason: reason ?? null }),
  similarity: (examId: string, minShared = 3, minRatio = 0.6) => rpc<SimilarityPair[]>('exam_similarity', { p_exam: examId, p_min_shared: minShared, p_min_ratio: minRatio }),
  /** Principal / admin: allow browser exams (practice) or not, and set the staff exit code (stored salted + hashed). */
  setSecurity: (org: string, branch: string, secureRequired: boolean, exitCode?: string) => rpc<void>('exam_security_set', { p_org: org, p_branch: branch, p_secure_required: secureRequired, p_exit_code: exitCode ?? null }),
};
