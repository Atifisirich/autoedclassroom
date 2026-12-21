// Typed wrappers over the classroom RPCs (Postgres, schema `classroom`) and the `classroom-api` edge function.
// Student data is only reachable through these calls: each one checks the caller's role and writes the access log.
import { rpc, fn, supabase } from './supabase';
import type { AgentAnswer, GradeResult, LessonScript, Question, ScriptChecks } from '../shared/types';
import type { CoverageAlert, CoverageSnapshot, ExamGenerateInput, ExamGenerateResult, ExamPlan, ExamsMonth, LessonPause, ModerationItem, PlanGenerateResult, PlanInputs, QualityNote, QualityRow, QualitySample, SchoolCalendarRow, TermPlanRow } from '../shared/plan/api-types';
import type { AnswerDrawRequest, AnswerDrawResponse, Beat, Blueprint, CheckResult, NextBeatRequest, NextBeatResponse, TeacherPersona } from '../shared/teaching/types';

export type Role = 'admin' | 'principal' | 'coordinator' | 'reviewer' | 'mentor' | 'counsellor' | 'student' | 'parent';
export interface Grant { id: string; org_id: string; org_name: string; branch_id: string | null; role: Role; section_id: string | null; student_id: string | null; student_name: string | null; student_section_id: string | null }
export interface SchoolSettings { org_id: string; branch_id: string; branch_name: string; enabled: boolean; plan: 'co_teacher' | 'classroom'; price_per_student_paise: number; camera_mode: 'off' | 'attendance_exams' | 'row_attention' | 'student_attention'; languages: string[]; teach_language: string; lost_threshold: number; monthly_ai_limit_inr: number; daily_ai_alert_inr: number; photoreal_avatar: boolean; home_tutor: boolean; whatsapp_live: boolean; staff_rank_lists: boolean; providers: Record<string, string>; avatar: { name: string; voice: string; skin: string; accent: string } }
export interface WhoAmI { user_id: string; email: string; grants: Grant[]; settings: SchoolSettings[] }
export interface SectionInfo { classroom_id: string; section_id: string; label: string; grade: number; board: string; branch_id: string; room: string | null; device_code: string | null; n_students: number }
export interface RosterStudent { id: string; name: string; roll_no: string | null; house: string | null; prefs: StudentPrefs | null }
export interface StudentPrefs { house: string | null; language: string; dyslexia_font: boolean; read_aloud: boolean; slow_pace: boolean; extra_time_pct: number; simplified_worksheets: boolean }
export interface ScriptRow { id: string; org_id: string | null; node_id: string | null; board: string; grade: number; subject: string; title: string; language: string; version: number; status: 'draft' | 'in_review' | 'checked' | 'retired'; script: LessonScript; checks: ScriptChecks; generated_by: string; review_notes: string | null; checked_by: string | null; checked_at: string | null; created_at: string; updated_at: string }
export interface ScriptSummary { id: string; title: string; subject: string; grade: number; version: number; node_id: string | null; shared: boolean; segments: number; checked_at: string }
export interface Cursor { seg: number; variant?: string; word?: number; playing?: boolean; pace: number; lang: 'en' | 'hi' | 'te' }
export interface ClassSession { id: string; org_id: string; branch_id: string; classroom_id: string; section_id: string; script_id: string | null; mode: SessionMode; status: 'scheduled' | 'live' | 'paused' | 'ended'; mentor_user_id: string; subject: string | null; date: string; started_at: string; ended_at: string | null; cursor: Cursor; summary: Record<string, any> }
export type SessionMode = 'full_teach' | 'co_teach' | 'practice' | 'revision' | 'substitution' | 'lab';
export interface PollTally { poll_id: string; kind: string; closed: boolean; question: Question; answer: string | null; counts: Record<string, number>; responded: number; correct: number; total: number; waiting: { id: string; name: string }[] | null }
export interface SessionState { session: ClassSession; staff: boolean; me: string | null; poll: PollTally | null; my_answer: string | null; lost: { count: number; total: number }; hands: { student_id: string; name?: string; at?: string }[] }
export interface SyllabusNode { id: string; org_id: string | null; board: string; grade: number; subject: string; kind: 'chapter' | 'topic' | 'skill'; parent_id: string | null; seq: number; name: string; code: string | null; prerequisites: string[]; est_periods: number }
export interface NoteRow { id: string; student_id: string; subject: string | null; kind: 'auto' | 'hand' | 'typed' | 'voice' | 'tidy'; title: string; content: any; text_index: string; teacher_remark: string | null; stamped_at: string | null; created_at: string; updated_at: string }
export interface AssignmentSummary { assignment_id: string; worksheet_id: string; title: string; subject: string | null; level: 'support' | 'core' | 'stretch'; status: 'assigned' | 'submitted' | 'graded' | 'verified'; due_on: string | null; marks: number | null; max_marks: number | null; n_questions: number }
export interface AssignmentDetail { assignment: AssignmentSummary; items: Question[]; last_submission: null | { id: string; answers: Record<string, any>; pages: any[]; ai_marks: number; max_marks: number; feedback: GradeResult['results']; final_marks: number | null; teacher_verified: boolean; needs_review: boolean; fixit: Record<string, any> } }
export interface SkillMapTopic { id: string; name: string; status: 'mastered' | 'shaky' | 'weak' | 'not_started'; score: number | null; attempts: number; evidence: { ok: boolean; at: string; src?: string; q?: string }[] }
export interface SkillMap { student: { id: string; name: string }; subjects: { subject: string; chapters: { id: string; name: string; topics: SkillMapTopic[] }[] }[]; error_patterns: { subject: string | null; pattern: string; count: number; last_seen: string }[]; advice: { student: string[]; mentor: string[]; parent: string[] }; trend: { week: string; accuracy: number | null }[] }
export interface ExamSummary { id: string; title: string; subject: string; section_id: string; duration_min: number; starts_at: string | null; ends_at: string | null; status: 'draft' | 'scheduled' | 'live' | 'closed' | 'results_released'; n_questions: number; max_marks: number; my?: { status: string; final_marks: number | null; max_marks: number | null } | null; counts?: { started: number; submitted: number; needs_verify: number }; release_at?: string | null; results_release_at?: string | null; review_status?: 'none' | 'pending' | 'approved' | 'rejected'; syllabus?: { node_id: string; name: string }[]; term?: string | null }
export interface ExamPaper { exam_session_id: string; exam: { id: string; title: string; subject: string; duration_min: number; settings: Record<string, any> }; questions: Question[]; answers: Record<string, any>; deadline: string; seat: string | null; status: string }
export interface AgentReport { id: string; org_id: string; branch_id: string | null; from_agent: string; to_agent: string; section_id: string | null; kind: 'daily' | 'weekly' | 'brief' | 'group'; period_start: string; period_end: string; content: any; narrative: string | null; created_at: string }
export interface AgentDecision { id: string; org_id: string; branch_id: string | null; agent: string; kind: string; title: string; detail: string | null; payload: any; needs_role: Role; status: 'proposed' | 'approved' | 'rejected' | 'done'; decided_at: string | null; decision_note: string | null; created_at: string }
export interface ClassroomAdminRow { id: string; section_id: string; branch_id: string; branch_name: string; label: string; grade: number; board: string; room_label: string | null; device_code: string | null; active: boolean; students: number }
export type AgentName = 'class_daily' | 'coordinator_weekly' | 'principal_brief' | 'wellbeing' | 'parent_digest' | 'group' | 'plan_week' | 'nightly';

export interface TeacherIdRow { id: string; org_id: string; section_id: string; section_label: string | null; subject: string; grade: number; board: string; persona: { name: string; voice?: string; languages: string[]; style: string; paceWpm: number; honorific: string }; coordinator_user_id: string | null; active: boolean }
export interface TimetableSlot { id: string; teacher_id: string; weekday: number; start_time: string; end_time: string; period_label: string | null; blueprint_id: string | null; plan_item_id: string | null; subject: string; teacher_name: string; persona: TeacherIdRow['persona'] }
export type CurrentSlot = { none: true; now_ist: string; weekday: number } | { none: false; now_ist: string; weekday: number; slot: { id: string; start_time: string; end_time: string; period_label: string | null }; teacher: { id: string; section_id: string; subject: string; grade: number; board: string; persona: TeacherIdRow['persona'] }; blueprint_id: string | null; plan_item_id: string | null };
export interface FeedbackCard { id: string; submission_id: string; subject: string | null; strengths: string[]; fix: string[]; do_next: string[]; summary: string | null; recheck_on: string | null; practice_set_id: string | null; lang: 'en' | 'hi' | 'te'; created_at: string }
export interface PracticeSetRow { id: string; title: string; skill: string | null; subject: string | null; recheck_on: string; status: 'open' | 'done'; n_questions: number; correct: number | null; total: number | null; check_due: boolean }
export interface StudentProfile { student: { id: string; first_name: string; section_id: string; section: string | null; grade: number | null }; language: 'en' | 'hi' | 'te'; level: 'support' | 'core' | 'stretch'; skills: { node_id: string; name: string; subject: string; score: number; attempts: number; status: 'mastered' | 'shaky' | 'weak' }[]; work_on: { node_id: string; name: string; subject: string; score: number }[]; patterns: { subject: string | null; pattern: string; count: number }[]; prefs: Partial<StudentPrefs>; teachers: { id: string; subject: string; persona: TeacherIdRow['persona'] }[] }
export interface StudentToday { date: string; weekday: number; timetable: { start_time: string; end_time: string; period_label: string | null; subject: string; teacher_name: string }[]; taught: { session_id: string; subject: string | null; title: string | null; recap: string[]; date: string }[]; due: AssignmentSummary[]; cards: FeedbackCard[]; practice: { id: string; title: string; skill: string | null; subject: string | null; recheck_on: string; check_due: boolean }[] }
export interface ParentWeekly { first_name: string; from: string; to: string; lang: 'en' | 'hi' | 'te'; taught: { date: string; subject: string | null; title: string | null; recap: string[]; dinner: string[] }[]; did: { worksheets: number; items: { title: string; subject: string | null; marks: number | null; max: number | null }[]; practice_done: number; practice_open: number }; strong: string[]; practise: string[]; home_tip: string | null }

export const api = {
  // ── identity & setup
  whoami: () => rpc<WhoAmI>('whoami'),
  sections: (org: string) => rpc<SectionInfo[]>('sections', { p_org: org }),
  roster: (section: string) => rpc<RosterStudent[]>('roster', { p_section: section }),
  settingsUpdate: (org: string, branch: string, patch: Partial<SchoolSettings>) => rpc<SchoolSettings>('settings_update', { p_org: org, p_branch: branch, p_patch: patch }),
  staffList: (org: string) => rpc<{ id: string; email: string; role: Role; section_id: string | null; student_id: string | null; student_name: string | null }[]>('staff_list', { p_org: org }),
  grantRole: (org: string, email: string, role: Role, opts: { section?: string; student?: string; branch?: string } = {}) => rpc<string>('grant_role', { p_org: org, p_email: email, p_role: role, p_section: opts.section ?? null, p_student: opts.student ?? null, p_branch: opts.branch ?? null }),
  revokeRole: (grant: string) => rpc<void>('revoke_role', { p_grant: grant }),
  prefsUpdate: (student: string, patch: Partial<StudentPrefs>) => rpc<StudentPrefs>('prefs_update', { p_student: student, p_patch: patch }),

  // ── syllabus & lessons (staff read tables directly under RLS)
  async syllabus(filter: { board?: string; grade?: number; subject?: string }): Promise<SyllabusNode[]> {
    let q = supabase.from('syllabus_nodes').select('*').order('grade').order('subject').order('seq');
    if (filter.board) q = q.eq('board', filter.board);
    if (filter.grade) q = q.eq('grade', filter.grade);
    if (filter.subject) q = q.eq('subject', filter.subject);
    const { data, error } = await q.limit(5000);
    if (error) throw new Error(error.message);
    return data as SyllabusNode[];
  },
  async scripts(filter: { grade?: number; subject?: string; status?: string } = {}): Promise<Omit<ScriptRow, 'script'>[]> {
    let q = supabase.from('lesson_scripts').select('id,org_id,node_id,board,grade,subject,title,language,version,status,checks,generated_by,review_notes,checked_by,checked_at,created_at,updated_at').order('updated_at', { ascending: false });
    if (filter.grade) q = q.eq('grade', filter.grade);
    if (filter.subject) q = q.eq('subject', filter.subject);
    if (filter.status) q = q.eq('status', filter.status);
    const { data, error } = await q.limit(500);
    if (error) throw new Error(error.message);
    return data as any;
  },
  async script(id: string): Promise<ScriptRow> {
    const { data, error } = await supabase.from('lesson_scripts').select('*').eq('id', id).single();
    if (error) throw new Error(error.message);
    return data as ScriptRow;
  },
  /** Creates a draft. Status is forced to `draft` by the database. */
  async scriptCreate(row: { org_id: string; node_id?: string | null; grade: number; subject: string; title: string; script: LessonScript; checks: ScriptChecks; generated_by: string }): Promise<ScriptRow> {
    const { data, error } = await supabase.from('lesson_scripts').insert(row).select('*').single();
    if (error) throw new Error(error.message);
    return data as ScriptRow;
  },
  /** Saves edits. Editing a checked lesson sends it back to draft with a new version (database trigger). */
  async scriptSave(id: string, patch: { title?: string; script?: LessonScript; checks?: ScriptChecks }): Promise<ScriptRow> {
    const { data, error } = await supabase.from('lesson_scripts').update(patch).eq('id', id).select('*').single();
    if (error) throw new Error(error.message);
    return data as ScriptRow;
  },
  scriptReview: (id: string, action: 'submit' | 'approve' | 'reject' | 'retire', note?: string) => rpc<{ id: string; status: string; version: number }>('script_review', { p_script: id, p_action: action, p_note: note ?? null }),
  checkedScripts: (section: string) => rpc<ScriptSummary[]>('checked_scripts', { p_section: section }),
  /** Answer-free copy of a checked lesson, for student devices and parents. */
  studentScript: (script: string, section: string) => rpc<{ id: string; title: string; subject: string; grade: number; version: number; script: LessonScript }>('student_script', { p_script: script, p_section: section }),
  async flags(org: string) {
    const { data, error } = await supabase.from('lesson_flags').select('*').eq('org_id', org).order('created_at', { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return data as { id: string; script_id: string; session_id: string; segment_id: string | null; note: string; status: string; created_at: string }[];
  },
  flagResolve: (flag: string, status: 'resolved' | 'dismissed') => rpc<void>('flag_resolve', { p_flag: flag, p_status: status }),
  /** Subject Expert Agent: drafts a lesson for a syllabus topic (LLM when a key is configured, else the built-in template). */
  generateLesson: (p: { org_id: string; node_id?: string; topic: string; chapter?: string; grade: number; subject: string }) => fn<{ script: LessonScript; checks: ScriptChecks; provider: string }>('generate_lesson', p),

  // ── live class
  sessionStart: (classroom: string, script: string | null, mode: SessionMode = 'full_teach', lang: string = 'en') => rpc<ClassSession>('session_start', { p_classroom: classroom, p_script: script, p_mode: mode, p_lang: lang }),
  sessionUpdate: (session: string, patch: { status?: 'live' | 'paused'; cursor?: Partial<Cursor> }) => rpc<void>('session_update', { p_session: session, p_status: patch.status ?? null, p_cursor: patch.cursor ?? null }),
  sessionEvent: (session: string, actor: 'agent' | 'mentor' | 'system', kind: string, payload: Record<string, any> = {}) => rpc<void>('session_event', { p_session: session, p_actor: actor, p_kind: kind, p_payload: payload }),
  activeSession: (section: string) => rpc<ClassSession | null>('active_session', { p_section: section }),
  sessionState: (session: string) => rpc<SessionState>('session_state', { p_session: session }),
  sessionEnd: (session: string) => rpc<Record<string, any>>('session_end', { p_session: session }),
  sessionLog: (session: string) => rpc<{ session: ClassSession; events: { at: string; actor: string; kind: string; payload: any }[] }>('session_log', { p_session: session }),
  sessionsRecent: (section: string, limit = 20) => rpc<{ id: string; date: string; status: string; mode: string; subject: string | null; script_id: string | null; title: string | null; started_at: string; ended_at: string | null; summary: any }[]>('sessions_recent', { p_section: section, p_limit: limit }),
  pollOpen: (session: string, qref: string | null, kind: 'prior' | 'check' | 'exit' | 'poll' | 'you_try' = 'check', question?: Question) => rpc<{ poll_id: string; kind: string; question: Question }>('poll_open', { p_session: session, p_qref: qref, p_kind: kind, p_question: question ?? null }),
  pollRespond: (poll: string, answer: string, ms?: number) => rpc<{ recorded: boolean }>('poll_respond', { p_poll: poll, p_answer: answer, p_ms: ms ?? null }),
  pollResults: (poll: string, close = false) => rpc<PollTally>('poll_results', { p_poll: poll, p_close: close }),
  /** Demo aid: answers for students without a device. Marked simulated; never feeds skill maps. */
  simulatePoll: (poll: string, accuracy = 0.7) => rpc<number>('simulate_poll', { p_poll: poll, p_accuracy: accuracy }),
  simulateLost: (session: string, n = 6) => rpc<void>('simulate_lost', { p_session: session, p_n: n }),
  lostSignal: (session: string, segment?: string) => rpc<void>('lost_signal', { p_session: session, p_segment: segment ?? null }),
  handRaise: (session: string, up = true) => rpc<void>('hand_raise', { p_session: session, p_up: up }),
  handAnswer: (session: string, student: string) => rpc<void>('hand_answer', { p_session: session, p_student: student }),
  coldCall: (session: string) => rpc<{ id: string; name: string }>('cold_call', { p_session: session }),
  behaviourLog: (student: string, category: 'note' | 'follow_up' | 'positive' | 'incident', note: string, session?: string) => rpc<string>('behaviour_log', { p_student: student, p_category: category, p_note: note, p_session: session ?? null }),
  lessonFlag: (session: string, segment: string | null, note: string) => rpc<string>('lesson_flag', { p_session: session, p_segment: segment, p_note: note }),
  /** Voice / typed doubt in class. Answer is grounded in the checked lesson; low confidence → flagged to the mentor. */
  doubt: (p: { session_id: string; question: string; lang?: string }) => fn<AgentAnswer & { thread_id: string }>('doubt', p),

  // ── student
  studentHome: (student: string) => rpc<{ student: { id: string; name: string; section_id: string; section: string; grade: number; house: string | null; prefs: StudentPrefs | null }; live: ClassSession | null; pending: AssignmentSummary[]; goals: { id: string; title: string; target: number; done: number; status: string }[]; stats: { streak_days: number; points: number; badges: string[] }; notes: NoteRow[]; exams: ExamSummary[]; house_board: { house: string; points: number }[]; home_tutor: boolean; mood_today: number | null }>('student_home', { p_student: student }),
  notesList: (student: string, q?: string) => rpc<NoteRow[]>('notes_list', { p_student: student, p_q: q ?? null }),
  noteGet: (note: string) => rpc<NoteRow>('note_get', { p_note: note }),
  noteSave: (p: { student: string; id?: string; kind: NoteRow['kind']; title: string; subject?: string | null; content: any; text: string }) => rpc<string>('note_save', { p_student: p.student, p_id: p.id ?? null, p_kind: p.kind, p_title: p.title, p_subject: p.subject ?? null, p_content: p.content, p_text: p.text }),
  noteDelete: (note: string) => rpc<void>('note_delete', { p_note: note }),
  noteStamp: (note: string, remark: string) => rpc<void>('note_stamp', { p_note: note, p_remark: remark }),
  /** AI tidy-up: clean notes, mind map, flashcards or one-page summary from a note. Saves a new `tidy` note. */
  tidyNote: (p: { note_id: string; mode: 'clean' | 'mindmap' | 'flashcards' | 'summary' }) => fn<{ note_id: string; content: any }>('tidy_note', p),
  assignments: (student: string) => rpc<AssignmentSummary[]>('assignments_list', { p_student: student }),
  assignment: (assignment: string) => rpc<AssignmentDetail>('assignment_get', { p_assignment: assignment }),
  /** Submit a worksheet. `answers[qid]` = string, or { final, steps: string[] } for `steps` questions. `pages` = stylus strokes per question. */
  gradeSubmission: (p: { assignment_id: string; answers: Record<string, any>; pages?: any[] }) => fn<GradeResult & { submission_id: string }>('grade_submission', p),
  /** Fix-it loop: after a wrong answer → hint, then a similar question until one is right. */
  fixit: (p: { assignment_id: string; question_id: string; answer?: any; stage: 'hint' | 'similar' | 'answer_similar' }) => fn<{ hint?: string; question?: Question; correct?: boolean; feedback?: string }>('fixit', p),
  skillMap: (student: string, subject?: string) => rpc<SkillMap>('skill_map', { p_student: student, p_subject: subject ?? null }),
  moodCheckin: (student: string, mood: number) => rpc<void>('mood_checkin', { p_student: student, p_mood: mood }),
  tutorThreads: (student: string) => rpc<{ id: string; title: string | null; subject: string | null; created_at: string; tries: number }[]>('tutor_threads', { p_student: student }),
  tutorThread: (thread: string) => rpc<{ id: number; role: 'student' | 'mentor' | 'agent'; content: string; board_commands: any; citations: any[]; flagged: boolean; created_at: string }[]>('tutor_thread', { p_thread: thread }),
  /** Personal tutor. Socratic by default; `show_answer` is honoured only after two tries. `image` = data URL of a photographed problem. */
  tutor: (p: { student_id: string; thread_id?: string; message: string; subject?: string; show_answer?: boolean; image?: string; lang?: string }) => fn<AgentAnswer & { thread_id: string; tries: number }>('tutor', p),
  revisionPlan: (p: { student_id: string; subject?: string; exam_id?: string }) => rpc<{ id: string; title: string; items: { day: number; node_id: string; topic: string; why: string; minutes: number }[] }>('revision_plan', { p_student: p.student_id, p_subject: p.subject ?? null, p_exam: p.exam_id ?? null }),

  // ── exams
  examsForStudent: (student: string) => rpc<ExamSummary[]>('exams_for_student', { p_student: student }),
  examStart: (exam: string) => rpc<ExamPaper>('exam_start', { p_exam: exam }),
  examSave: (examSession: string, answers: Record<string, any>) => rpc<void>('exam_save', { p_exam_session: examSession, p_answers: answers }),
  examEvent: (examSession: string, kind: 'tab_switch' | 'blur' | 'fullscreen_exit' | 'snapshot' | 'paste' | 'resume', detail: Record<string, any> = {}) => rpc<{ count: number; limit: number }>('exam_event', { p_exam_session: examSession, p_kind: kind, p_detail: detail }),
  examSubmit: (p: { exam_session_id: string; answers: Record<string, any>; auto?: boolean }) => fn<{ submitted: boolean }>('exam_submit', p),
  examList: (section: string) => rpc<ExamSummary[]>('exam_list', { p_section: section }),
  examCreate: (p: { section_id: string; subject: string; title: string; term?: string; duration_min: number; starts_at?: string; questions: Question[]; settings?: Record<string, any> }) => rpc<string>('exam_create', { p: p }),
  /** Builds a draft paper from checked lessons + the question bank for the chosen topics. */
  examDraft: (p: { section_id: string; subject: string; node_ids?: string[]; n?: number }) => rpc<Question[]>('exam_draft', { p_section: p.section_id, p_subject: p.subject, p_nodes: p.node_ids ?? null, p_n: p.n ?? 10 }),
  examSetStatus: (exam: string, status: 'scheduled' | 'live' | 'closed') => rpc<void>('exam_set_status', { p_exam: exam, p_status: status }),
  examReview: (exam: string) => rpc<{ exam: any; sessions: { id: string; student_id: string; name: string; status: string; answers: Record<string, any>; ai_marks: Record<string, any> | null; teacher_marks: Record<string, number>; final_marks: number | null; max_marks: number | null; needs_verify: boolean; proctor_events: any[]; auto_submitted: boolean }[]; analysis: { id: string; text: string; accuracy: number | null; n: number }[] }>('exam_review', { p_exam: exam }),
  examVerify: (examSession: string, marks: Record<string, number>) => rpc<void>('exam_verify', { p_exam_session: examSession, p_marks: marks }),
  /** Results are released only when every long answer has been verified by a teacher. Also drafts report cards. */
  examRelease: (exam: string) => rpc<{ released: number }>('exam_release', { p_exam: exam }),
  reportCards: (section: string, term: string) => rpc<{ id: string; student_id: string; name: string; term: string; marks: any[]; ai_remark: string | null; mentor_remark: string | null; principal_remark: string | null; status: string }[]>('report_cards', { p_section: section, p_term: term }),
  reportCardSave: (id: string, patch: { mentor_remark?: string; principal_remark?: string; sign?: boolean }) => rpc<void>('report_card_save', { p_id: id, p_patch: patch }),

  // ── mentor / coordinator views
  sectionOverview: (section: string) => rpc<{ students: { id: string; name: string; roll_no: string | null; mastery: number | null; weak: number; pending: number; last_active: string | null; follow_up: boolean }[]; topics: { node_id: string; name: string; subject: string; class_avg: number; weak_students: number }[]; coverage: { subject: string; taught: number; planned: number }[] }>('section_overview', { p_section: section }),
  submissionsReview: (section: string) => rpc<{ id: string; student_id: string; name: string; title: string; ai_marks: number; max_marks: number; needs_review: boolean; teacher_verified: boolean; submitted_at: string; feedback: any; answers: any; pages: any }[]>('submissions_review', { p_section: section }),
  submissionVerify: (submission: string, finalMarks: number) => rpc<void>('submission_verify', { p_submission: submission, p_final_marks: finalMarks }),
  peerPairs: (section: string) => rpc<{ id: string; topic: string | null; strong: string; weak: string; task: string | null; status: string }[]>('peer_pairs_list', { p_section: section }),
  async lessonPlans(section: string) {
    const { data, error } = await supabase.from('lesson_plans').select('*').eq('section_id', section).order('period_start', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    return data as { id: string; section_id: string; subject: string; level: 'annual' | 'term' | 'week'; period_start: string; period_end: string | null; items: any[]; status: string; approved_at: string | null }[];
  },
  planApprove: (plan: string, approve: boolean) => rpc<void>('plan_approve', { p_plan: plan, p_approve: approve }),

  // ── agents
  agentRun: (org: string, branch: string | null, agent: AgentName, args: Record<string, any> = {}) => rpc<{ run_id: string; status: string; output: any }>('agent_run', { p_org: org, p_branch: branch, p_agent: agent, p_args: args }),
  async reports(org: string, filter: { to?: string; kind?: string; section?: string } = {}): Promise<AgentReport[]> {
    let q = supabase.from('agent_reports').select('*').eq('org_id', org).order('period_start', { ascending: false }).order('created_at', { ascending: false });
    if (filter.to) q = q.eq('to_agent', filter.to);
    if (filter.kind) q = q.eq('kind', filter.kind);
    if (filter.section) q = q.eq('section_id', filter.section);
    const { data, error } = await q.limit(100);
    if (error) throw new Error(error.message);
    return data as AgentReport[];
  },
  async decisions(org: string, status?: string): Promise<AgentDecision[]> {
    let q = supabase.from('agent_decisions').select('*').eq('org_id', org).order('created_at', { ascending: false });
    if (status) q = q.eq('status', status);
    const { data, error } = await q.limit(200);
    if (error) throw new Error(error.message);
    return data as AgentDecision[];
  },
  async agentRuns(org: string) {
    const { data, error } = await supabase.from('agent_runs').select('*').eq('org_id', org).order('started_at', { ascending: false }).limit(60);
    if (error) throw new Error(error.message);
    return data as { id: string; agent: string; trigger: string; status: string; steps: any[]; output: any; error: string | null; started_at: string; finished_at: string | null }[];
  },
  decisionAct: (decision: string, action: 'approve' | 'reject', note?: string) => rpc<void>('decision_act', { p_decision: decision, p_action: action, p_note: note ?? null }),
  /** Counsellor ONLY (the principal and admin are refused by the database). Never part of the agent report chain. */
  wellbeingList: (org: string) => rpc<{ id: string; student_id: string; name: string; section: string; reason: string; signals: any; status: string; notes: string | null; created_at: string }[]>('wellbeing_list', { p_org: org }),
  wellbeingUpdate: (flag: string, status: 'acknowledged' | 'closed', notes?: string) => rpc<void>('wellbeing_update', { p_flag: flag, p_status: status, p_notes: notes ?? null }),
  /** Principal / admin / counsellor: anonymised totals only — no names, classes, reasons or notes. */
  wellbeingCounts: (org: string) => rpc<{ open: number; acknowledged: number; closed: number; new_7d: number }>('wellbeing_counts', { p_org: org }),
  /** Admin / principal: classrooms (boards) of the school, and the class sections that do not have one yet. */
  classroomList: (org: string) => rpc<ClassroomAdminRow[]>('classroom_list', { p_org: org }),
  classroomSectionsAvailable: (org: string) => rpc<{ section_id: string; name: string; programme: string; branch_id: string; branch_name: string; grade: number; board: string; students: number }[]>('classroom_sections_available', { p_org: org }),
  classroomSave: (org: string, f: { id?: string | null; section?: string | null; label: string; grade: number; board: string; room?: string | null; code?: string | null; active?: boolean }) =>
    rpc<ClassroomAdminRow>('classroom_save', { p_org: org, p_id: f.id ?? null, p_section: f.section ?? null, p_label: f.label, p_grade: f.grade, p_board: f.board, p_room: f.room ?? null, p_code: f.code ?? null, p_active: f.active ?? true }),
  dashboardSchool: (org: string, branch: string) => rpc<any>('dashboard_school', { p_org: org, p_branch: branch }),
  dashboardGroup: (org: string) => rpc<{ branches: { branch_id: string; name: string; enabled: boolean; classrooms: number; students: number; syllabus_pace: number | null; accuracy: number | null; attendance: number | null; ai_cost_inr: number; sessions_30d: number }[] }>('dashboard_group', { p_org: org }),
  parentMessages: (org: string, student?: string) => rpc<{ id: string; student_id: string | null; name: string | null; to_role: string; kind: string; language: string; body: string; status: string; created_at: string }[]>('parent_messages_list', { p_org: org, p_student: student ?? null }),

  // ── compliance, cost, billing
  consentList: (section: string) => rpc<{ student_id: string; name: string; consents: Record<string, { granted: boolean; at: string; source: string }> }[]>('consent_list', { p_section: section }),
  consentSet: (student: string, purpose: string, granted: boolean, source = 'paper_form') => rpc<void>('consent_set', { p_student: student, p_purpose: purpose, p_granted: granted, p_source: source }),
  costDashboard: (org: string, branch: string, month: string) => rpc<{ month: string; total_inr: number; limit_inr: number; daily_alert_inr: number; by_feature: { feature: string; cost_inr: number; calls: number; cached: number }[]; by_classroom: { classroom_id: string | null; label: string; cost_inr: number; per_student_inr: number; over_limit: boolean }[]; by_day: { day: string; cost_inr: number; alert: boolean }[]; by_provider: { provider: string; cost_inr: number }[] }>('cost_dashboard', { p_org: org, p_branch: branch, p_month: month }),
  billingSummary: (org: string, month: string) => rpc<{ month: string; lines: { branch: string; plan: string; students: number; unit_paise: number; amount_paise: number }[]; addons: { kind: string; count: number; amount_paise: number }[]; total_paise: number }>('billing_summary', { p_org: org, p_month: month }),
  addonSet: (p: { org: string; kind: 'home_tutor' | 'photoreal_avatar' | 'olympiad_track'; student?: string; classroom?: string; on: boolean }) => rpc<void>('addon_set', { p_org: p.org, p_kind: p.kind, p_student: p.student ?? null, p_classroom: p.classroom ?? null, p_on: p.on }),
  accessLog: (org: string, student?: string, limit = 200) => rpc<{ at: string; email: string | null; role: string | null; action: string; entity: string | null; student: string | null }[]>('access_log_list', { p_org: org, p_student: student ?? null, p_limit: limit }),
  dataRequestCreate: (student: string, kind: 'export' | 'delete') => rpc<string>('data_request_create', { p_student: student, p_kind: kind }),
  dataRequests: (org: string) => rpc<{ id: string; student_id: string; name: string; kind: string; status: string; created_at: string }[]>('data_requests_list', { p_org: org }),
  dataRequestHandle: (request: string, action: 'approve' | 'reject') => rpc<any>('data_request_handle', { p_request: request, p_action: action }),
  /** Everything Classroom holds about one child (parent data view / export). */
  dataExport: (student: string) => rpc<Record<string, any>>('data_export', { p_student: student }),
  inspectionReport: (org: string, branch: string) => rpc<Record<string, any>>('inspection_report', { p_org: org, p_branch: branch }),

  // ── parent
  parentHome: (student: string) => rpc<{ student: { id: string; name: string; section: string; grade: number }; today: { session_id: string; script_id: string | null; section_id: string; title: string | null; subject: string | null; date: string; dinner: string[]; recap: string[] }[]; progress: { subject: string; mastered: number; shaky: number; weak: number }[]; messages: { kind: string; body: string; created_at: string; language: string }[]; addons: { home_tutor: boolean }; requests: { id: string; kind: string; status: string; created_at: string }[] }>('parent_home', { p_student: student }),

  // ── teacher upskilling (own rows, RLS)
  async training(org: string, user: string) {
    const { data, error } = await supabase.from('mentor_training').select('*').eq('org_id', org).eq('user_id', user);
    if (error) throw new Error(error.message);
    return data as { id: string; script_id: string; status: string; quiz_score: number | null; self_notes: string | null; feedback: string | null }[];
  },
  async trainingSave(row: { org_id: string; user_id: string; script_id: string; status: string; quiz_score?: number | null; self_notes?: string | null; feedback?: string | null }) {
    const { error } = await supabase.from('mentor_training').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id,script_id' });
    if (error) throw new Error(error.message);
  },
  /** Vendor TTS (Sarvam) through the edge function; returns null when no key is configured (use the browser voice). */
  tts: (p: { text: string; lang: string; org_id: string }) => fn<{ audio: string | null; provider: string }>('tts', p),

  // ── teacher brain (blueprints, live beats, answer-and-draw)
  blueprintGenerate: (p: { org_id: string; topic: string; subject: string; grade: number; chapter?: string; board?: string; durationMin?: number; node_id?: string; blueprint_id?: string; save?: boolean }) =>
    fn<{ blueprint_id: string | null; status: string; version: number | null; blueprint: Blueprint; checks: { ok: boolean; errors: string[]; warnings: string[]; stats: Record<string, number> }; provider: string; model: string; cost_inr: number; ms: number; calls: { part: string; attempt: number; ok: boolean; error?: string; ms: number }[]; sources_loaded: number }>('blueprint_generate', p),
  nextBeat: (p: Omit<NextBeatRequest, 'blueprint' | 'persona'> & { blueprint?: Blueprint; persona?: TeacherPersona }) => fn<NextBeatResponse>('next_beat', p),
  answerAndDraw: (p: AnswerDrawRequest) => fn<AnswerDrawResponse>('answer_and_draw', { ...p }),
  blueprintSave: (org: string, blueprint: Blueprint, id?: string, node?: string) => rpc<{ id: string; status: string; tier: 'A' | 'B'; version: number }>('blueprint_save', { p_org: org, p_blueprint: blueprint, p_id: id ?? null, p_node: node ?? null }),
  blueprintGet: (id: string) => rpc<{ id: string; org_id: string; node_id: string | null; topic: string; chapter: string | null; grade: number; subject: string; board: string; tier: 'A' | 'B'; status: 'draft' | 'in_review' | 'verified'; version: number; review_notes: string | null; verified_at: string | null; updated_at: string; blueprint: Blueprint }>('blueprint_get', { p_id: id }),
  blueprintList: (org: string, f: { grade?: number; subject?: string; status?: string } = {}) => rpc<{ id: string; topic: string; chapter: string | null; grade: number; subject: string; board: string; tier: 'A' | 'B'; status: 'draft' | 'in_review' | 'verified'; version: number; seeds: number; durationMin: number; node_id: string | null; updated_at: string }[]>('blueprint_list', { p_org: org, p_grade: f.grade ?? null, p_subject: f.subject ?? null, p_status: f.status ?? null }),
  blueprintVerify: (id: string, action: 'submit' | 'verify' | 'reject' | 'unverify', note?: string) => rpc<{ id: string; status: string; tier: 'A' | 'B'; version: number }>('blueprint_verify', { p_id: id, p_action: action, p_note: note ?? null }),
  /** Mentor / kiosk: attach the beat (seq from next_beat) or its check result to the session record. */
  beatLog: (session: string, seq: number, beat?: Beat | null, check?: CheckResult | null) => rpc<void>('beat_log', { p_session: session, p_seq: seq, p_beat: beat ?? null, p_check: check ?? null }),
  beatList: (session: string) => rpc<{ seq: number; beat: Beat; check_result: CheckResult | null; at: string }[]>('beat_list', { p_session: session }),
  // ── Teacher IDs, child profile, homework that teaches, practice loop (migrations 016–019)
  teacherIdList: (org: string, section?: string) => rpc<TeacherIdRow[]>('teacher_id_list', { p_org: org, p_section: section ?? null }),
  teacherIdUpsert: (org: string, t: { id?: string; section_id: string; subject: string; board?: string; persona: Record<string, any>; coordinator_user_id?: string | null; active?: boolean }) => rpc<string>('teacher_id_upsert', { p_org: org, p: t }),
  timetableGet: (section: string, weekday?: number) => rpc<TimetableSlot[]>('timetable_get', { p_section: section, p_weekday: weekday ?? null }),
  timetableSet: (section: string, slots: { teacher_id: string; weekday: number; start_time: string; end_time: string; period_label?: string | null; blueprint_id?: string | null; plan_item_id?: string | null }[]) => rpc<number>('timetable_set', { p_section: section, p_slots: slots }),
  currentSlot: (section: string, at?: string) => rpc<CurrentSlot>('current_slot', { p_section: section, p_at: at ?? new Date().toISOString() }),
  seedDemoTeacherIds: (org: string) => rpc<{ teacher_ids: number; slots: number }>('seed_demo_teacher_ids', { p_org: org }),
  studentProfileMe: (student?: string) => rpc<StudentProfile>('student_profile_me', { p_student: student ?? null }),
  studentToday: (student: string) => rpc<StudentToday>('student_today', { p_student: student }),
  feedbackCards: (student: string, limit = 10) => rpc<FeedbackCard[]>('feedback_cards_list', { p_student: student, p_limit: limit }),
  practiceSets: (student: string) => rpc<PracticeSetRow[]>('practice_sets_list', { p_student: student }),
  practiceSet: (id: string) => rpc<{ id: string; title: string; skill: string | null; subject: string | null; recheck_on: string; status: 'open' | 'done'; correct: number | null; total: number | null; items: Question[] }>('practice_set_get', { p_set: id }),
  homeworkSets: (section: string) => rpc<{ id: string; title: string; subject: string | null; due_at: string | null; minutes_budget: number; levels: Record<string, { worksheet_id: string; n_questions: number; minutes: number }>; n_assigned: number; created_at: string }[]>('homework_sets_list', { p_section: section }),
  parentWeeklySummary: (student: string) => rpc<ParentWeekly>('parent_weekly_summary', { p_student: student }),
  homeworkGenerate: (p: { section_id: string; session_id?: string; script_id?: string; blueprint_id?: string; blueprint?: Record<string, any>; due_at?: string; minutes_budget?: number; n_per_level?: number; title?: string }) =>
    fn<{ homework_id: string; worksheets: Record<string, string>; assigned: number; due_at: string; minutes_budget: number; minutes_cap_per_day: number; minutes_used_before: number; questions: Record<'support' | 'core' | 'stretch', number>; dropped: number }>('homework_generate', p),
  feedbackCard: (p: { submission_id: string; lang?: 'en' | 'hi' | 'te' }) => fn<{ card: FeedbackCard | null; practice_set_id: string | null; provider: string; fallback: boolean; created: boolean; reason?: string }>('feedback_card', p),
  practiceSubmit: (p: { practice_set_id: string; answers: Record<string, any> }) => fn<{ already_done: boolean; correct: number; total: number; mastery: number | null; recheck_on?: string; results: { id: string; correct: boolean; marks: number; max: number; feedback: string }[] }>('practice_submit', p),

  // ── Coordinator OS (plan.ts builder): term plans, coverage, teacher quality, exam wizard
  planInputs: (section: string, subject: string) => rpc<PlanInputs>('plan_inputs', { p_section: section, p_subject: subject }),
  termPlanSave: (p: { id?: string; section_id: string; subject: string; academic_year?: string; term?: string; start_date: string; end_date: string; items: unknown[]; params?: Record<string, unknown>; status?: 'draft' | 'proposed'; keep_approved?: boolean }) => rpc<string>('term_plan_save', { p }),
  termPlanApprove: (plan: string, approve = true) => rpc<void>('term_plan_approve', { p_plan: plan, p_approve: approve }),
  termPlanList: (section: string) => rpc<TermPlanRow[]>('term_plan_list', { p_section: section }),
  calendarList: (org: string, branch?: string) => rpc<SchoolCalendarRow[]>('calendar_list', { p_org: org, p_branch: branch ?? null }),
  calendarSave: (org: string, p: { id?: string; kind: string; title: string; starts_on: string; ends_on?: string; branch_id?: string | null; section_id?: string | null }) => rpc<string>('calendar_save', { p_org: org, p }),
  calendarDelete: (id: string) => rpc<void>('calendar_delete', { p_id: id }),
  planGenerate: (p: { section_id: string; subject: string; term?: string; academic_year?: string; start: string; end: string; order?: string[]; params?: Record<string, number>; calendar_extra?: unknown[]; today?: string; summaries?: boolean; save?: boolean; plan_id?: string; keep_approved?: boolean }) => fn<PlanGenerateResult>('plan_generate', p),
  coverageSnapshot: (section: string, subject?: string) => rpc<CoverageSnapshot>('coverage_snapshot', { p_section: section, p_subject: subject ?? null }),
  coverageAlerts: (org: string, branch?: string) => rpc<CoverageAlert[]>('coverage_alerts', { p_org: org, p_branch: branch ?? null }),
  teacherQuality: (org: string, branch?: string, days = 30) => rpc<QualityRow[]>('teacher_quality', { p_org: org, p_branch: branch ?? null, p_days: days }),
  qualitySamples: (org: string, days = 14, pct = 10) => rpc<QualitySample[]>('quality_samples', { p_org: org, p_days: days, p_pct: pct }),
  qualityNoteAdd: (org: string, p: { kind: 'parent_complaint' | 'facilitator_note' | 'review'; note: string; section_id?: string; script_id?: string; session_id?: string }) => rpc<string>('quality_note_add', { p_org: org, p }),
  qualityNoteResolve: (id: string) => rpc<void>('quality_note_resolve', { p_id: id }),
  qualityNotesList: (org: string, script?: string) => rpc<QualityNote[]>('quality_notes_list', { p_org: org, p_script: script ?? null }),
  lessonPauseSet: (org: string, script: string, paused: boolean, o: { section?: string; swap?: string; reason?: string } = {}) => rpc<void>('lesson_pause_set', { p_org: org, p_script: script, p_paused: paused, p_section: o.section ?? null, p_swap: o.swap ?? null, p_reason: o.reason ?? null }),
  lessonPausesList: (org: string) => rpc<LessonPause[]>('lesson_pauses_list', { p_org: org }),
  examGenerate: (p: ExamGenerateInput) => fn<ExamGenerateResult>('exam_generate', { ...p }),
  examWizardSave: (p: Record<string, unknown>) => rpc<string[]>('exam_wizard_save', { p }),
  examPlanGet: (exam: string) => rpc<ExamPlan>('exam_plan_get', { p_exam: exam }),
  examReviewDecide: (exam: string, approve: boolean, note?: string) => rpc<void>('exam_review_decide', { p_exam: exam, p_approve: approve, p_note: note ?? null }),
  examSchedule: (exam: string, p: { starts: string; ends?: string | null; release_at?: string | null; results_release_at?: string | null; results_auto?: boolean }) => rpc<{ visible_from: string; starts_at: string }>('exam_schedule', { p_exam: exam, p_starts: p.starts, p_ends: p.ends ?? null, p_release_at: p.release_at ?? null, p_results_release_at: p.results_release_at ?? null, p_results_auto: p.results_auto ?? false }),
  examModerationQueue: (exam: string) => rpc<ModerationItem[]>('exam_moderation_queue', { p_exam: exam }),
  examModerate: (item: string, marks: number) => rpc<void>('exam_moderate', { p_item: item, p_marks: marks }),
  examsMonth: (org: string, branch?: string) => rpc<ExamsMonth>('exams_month', { p_org: org, p_branch: branch ?? null }),
};
export type Api = typeof api;
