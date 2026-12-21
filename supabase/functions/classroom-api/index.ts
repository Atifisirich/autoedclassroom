// classroom-api — one edge function, many actions. Body: { action, ...payload }. Errors: { error } with a status.
// Each action authorises the caller through a user-scoped RPC first, then uses the service client for answer keys and writes.
import { agentNarrate, narrativeApply, outboxSend, textbookIngest } from './actions/agents.ts';
import { doubt, tutor } from './actions/doubts.ts';
import { examSubmit, fixit, gradeSubmission } from './actions/grading.ts';
import { homeworkGenerate, feedbackCard, practiceSubmit } from './actions/homework.ts';
import { examGenerate, planGenerate } from './actions/plan.ts';
import { aiPing, generateLesson } from './actions/lesson.ts';
import { tidy } from './actions/notes.ts';
import { answerAndDraw, blueprintGenerate, nextBeat } from './actions/teach.ts';
import { tts } from './actions/tts.ts';
import { HttpError, isObj, makeCtx, type Ctx } from './lib.ts';

declare const Deno: { serve(h: (req: Request) => Response | Promise<Response>): unknown };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const ACTIONS: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  generate_lesson: generateLesson,
  ai_ping: aiPing,
  grade_submission: gradeSubmission,
  fixit,
  exam_submit: examSubmit,
  doubt,
  tutor,
  tidy_note: tidy,
  tts,
  agent_narrate: agentNarrate,
  narrative_apply: narrativeApply,
  outbox_send: outboxSend,
  textbook_ingest: textbookIngest,
  blueprint_generate: blueprintGenerate,
  next_beat: nextBeat,
  answer_and_draw: answerAndDraw,
  plan_generate: planGenerate,
  exam_generate: examGenerate,
  homework_generate: homeworkGenerate,
  feedback_card: feedbackCard,
  practice_submit: practiceSubmit,
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'content-type': 'application/json' } });

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    let body: unknown;
    try { body = await req.json(); } catch { throw new HttpError(400, 'The request was not valid JSON.'); }
    if (!isObj(body) || typeof body.action !== 'string') throw new HttpError(400, 'action is required.');
    const run = Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : undefined;
    if (!run) throw new HttpError(404, `Unknown action "${body.action}".`);
    return json(await run(makeCtx(req, body)));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('classroom-api', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

Deno.serve(handle);
