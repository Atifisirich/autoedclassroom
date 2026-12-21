// Shared types for the secure exam. Pure types, no runtime code.
import type { Question } from '../shared/types';

export type SignalKind =
  | 'app_background' | 'focus_lost' | 'copy_paste_attempt' | 'face_absent' | 'multiple_faces' | 'network_drop' | 'time_anomaly'
  | 'rapid_answers' | 'devtools' | 'fullscreen_exit' | 'screenshot_attempt' | 'overlay' | 'unpinned' | 'lock_failed' | 'lock_released'
  | 'identity_pass' | 'identity_fail' | 'resume' | 'paused' | 'resumed' | 'extra_time' | 'practice_mode';

export interface ProctorSignal { kind: SignalKind; /** server-estimated epoch ms when it happened */ atMs: number; detail?: Record<string, unknown> }

export interface ExamPolicy {
  server_now_ms: number;
  secure_required: boolean;
  exit_salt: string | null;
  exit_hash: string | null;
  camera_consent: boolean;
  face_check: 'off' | 'flag' | 'required';
  snapshot: boolean;
  min_battery_pct: number;
}

/** What the exam_start RPC returns (same shape as ExamPaper in lib/api). */
export interface PaperPayload {
  exam_session_id: string;
  exam: { id: string; title: string; subject: string; duration_min: number; settings: Record<string, any> };
  questions: Question[];
  answers: Record<string, any>;
  deadline: string;
  seat: string | null;
  status: string;
}

export interface ControlState { server_now_ms: number; deadline_ms: number; paused: boolean; paused_remaining_ms: number | null; extra_minutes: number; status: string }

export type AnswerValue = string | { final: string; steps: string[] };

export interface Receipt {
  examSessionId: string;
  examId: string;
  title: string;
  answered: number;
  total: number;
  /** SHA-256 of the answers as they were handed in, so a student can show what they submitted */
  answersHash: string;
  submittedAtMs: number;
  auto: boolean;
  /** false while the hand-in is only queued on this device (no network yet) */
  confirmed: boolean;
  practice: boolean;
}
