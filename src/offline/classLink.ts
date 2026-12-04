// Network calls of a live class that must never stop the lesson: if the internet is down the call is queued
// and the class carries on. A class started offline gets a `local-…` id that is swapped for the real one on sync.
import { api, type ClassSession, type SessionMode } from '../lib/api';
import { flushQueue, isLocalId, isNetworkError, queueCall, resolvedId } from './cache';

/** Runs a network call; on any failure returns null instead of throwing. */
export async function soft<T>(f: () => Promise<T>): Promise<T | null> {
  try { return await f(); } catch { return null; }
}
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

async function sendOrQueue<T>(sessionId: string, live: () => Promise<T>, name: string, args: object): Promise<T | null> {
  if (isLocalId(sessionId) || offline()) { await queueCall(name, args); return null; }
  try { return await live(); }
  catch (e) { if (isNetworkError(e)) await queueCall(name, args); return null; }
}

function uuid(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`; }
}

/** Starts a class on the server, or on this device only when there is no internet. */
export async function startSession(p: { classroomId: string; sectionId: string; orgId: string; branchId: string; scriptId: string | null; mode: SessionMode; lang?: string; mentorUserId: string; subject?: string | null }): Promise<ClassSession> {
  const lang = p.lang ?? 'en';
  if (!offline()) {
    try { return await api.sessionStart(p.classroomId, p.scriptId, p.mode, lang); }
    catch (e) { if (!isNetworkError(e)) throw e; }
  }
  const id = `local-${uuid()}`;
  await queueCall('session_start', { p_classroom: p.classroomId, p_script: p.scriptId, p_mode: p.mode, p_lang: lang }, id);
  const now = new Date().toISOString();
  return {
    id, org_id: p.orgId, branch_id: p.branchId, classroom_id: p.classroomId, section_id: p.sectionId, script_id: p.scriptId, mode: p.mode,
    status: 'live', mentor_user_id: p.mentorUserId, subject: p.subject ?? null, date: now.slice(0, 10), started_at: now, ended_at: null,
    cursor: { seg: 0, pace: 1, lang: lang as 'en' | 'hi' | 'te' }, summary: {},
  };
}

export const logEvent = (sessionId: string, actor: 'agent' | 'mentor' | 'system', kind: string, payload: Record<string, any> = {}) =>
  sendOrQueue(sessionId, () => api.sessionEvent(sessionId, actor, kind, payload), 'session_event', { p_session: sessionId, p_actor: actor, p_kind: kind, p_payload: payload });

/** Saves where the class has reached. Not queued offline: only the latest position matters. */
export async function saveCursor(sessionId: string, patch: Parameters<typeof api.sessionUpdate>[1]): Promise<void> {
  if (isLocalId(sessionId) || offline()) return;
  await soft(() => api.sessionUpdate(sessionId, patch));
}

export const endSession = (sessionId: string) =>
  sendOrQueue(sessionId, () => api.sessionEnd(sessionId), 'session_end', { p_session: sessionId });

export const logBehaviour = (student: string, category: 'note' | 'follow_up' | 'positive' | 'incident', note: string, sessionId?: string) =>
  sendOrQueue(sessionId ?? '', () => api.behaviourLog(student, category, note, sessionId), 'behaviour_log', { p_student: student, p_category: category, p_note: note, p_session: sessionId ?? null });

export const flagLesson = (sessionId: string, segment: string | null, note: string) =>
  sendOrQueue(sessionId, () => api.lessonFlag(sessionId, segment, note), 'lesson_flag', { p_session: sessionId, p_segment: segment, p_note: note });

/** After the internet returns: send everything queued and report the class's real id if it was started offline. */
export async function syncSession(sessionId: string): Promise<string> {
  await flushQueue();
  if (!isLocalId(sessionId)) return sessionId;
  return (await resolvedId(sessionId)) ?? sessionId;
}
