// grade_submission, fixit, exam_submit — answer keys are read with the service client only after the caller is authorised.
import { gradeAll, gradeQuestion } from '../../../../src/shared/grading/grade.ts';
import type { Question } from '../../../../src/shared/types.ts';
import { authorise, HttpError, isObj, itemsOf, one, str, stripKey, svcRpc, type Ctx } from '../lib.ts';

async function worksheetFor(ctx: Ctx, assignmentId: string) {
  const asg = await one(ctx, 'worksheet_assignments', 'id', assignmentId, 'id,worksheet_id,student_id');
  const ws = await one(ctx, 'worksheets', 'id', asg.worksheet_id, 'id,questions,node_id,script_id');
  return { asg, ws, items: itemsOf(ws.questions) as Question[] };
}

export async function gradeSubmission(ctx: Ctx) {
  const assignment = str(ctx.body.assignment_id, 'assignment_id');
  const answers = isObj(ctx.body.answers) ? ctx.body.answers : {};
  const pages = Array.isArray(ctx.body.pages) ? ctx.body.pages : [];
  await authorise(ctx, 'assignment_get', { p_assignment: assignment });
  const { items } = await worksheetFor(ctx, assignment);
  if (!items.length) throw new HttpError(404, 'This worksheet has no questions.');
  const result = gradeAll(items, answers); // long answers come back with needsReview = true
  const id = await svcRpc<string>(ctx, 'record_submission', { p_assignment: assignment, p_answers: answers, p_pages: pages, p_result: result });
  return { ...result, submission_id: id };
}

export async function fixit(ctx: Ctx) {
  const assignment = str(ctx.body.assignment_id, 'assignment_id');
  const qid = str(ctx.body.question_id, 'question_id', 200);
  const stage = ctx.body.stage;
  if (stage !== 'hint' && stage !== 'similar' && stage !== 'answer_similar') throw new HttpError(400, 'Unknown stage.');
  await authorise(ctx, 'assignment_get', { p_assignment: assignment });
  const { asg, ws, items } = await worksheetFor(ctx, assignment);
  const q = items.find((x) => x.id === qid);
  if (!q) throw new HttpError(404, 'Question not found.');

  if (stage === 'hint') return { hint: q.hint ?? 'Read the question again slowly and write down what you know first.' };
  if (!q.similar) throw new HttpError(404, 'There is no practice question for this one yet.');
  if (stage === 'similar') return { question: stripKey(q.similar) as Question };

  const sim = q.similar as Question;
  const r = gradeQuestion(sim, ctx.body.answer);
  if (asg.student_id) {
    await svcRpc(ctx, 'record_practice', { p_student: asg.student_id, p_node: ws.node_id ?? null, p_correct: r.correct, p_src: 'fixit', p_q: q.id });
  }
  return { correct: r.correct, feedback: r.feedback };
}

export async function examSubmit(ctx: Ctx) {
  const sessionId = str(ctx.body.exam_session_id, 'exam_session_id');
  const answers = isObj(ctx.body.answers) ? ctx.body.answers : {};
  const auto = ctx.body.auto === true;
  await authorise(ctx, 'exam_save', { p_exam_session: sessionId, p_answers: answers }); // also proves the caller owns this sitting
  const es = await one(ctx, 'exam_sessions', 'id', sessionId, 'id,exam_id,student_id,answers');
  const exam = await one(ctx, 'exams', 'id', es.exam_id, 'id,questions');
  const items = itemsOf(exam.questions) as Question[];
  const result = gradeAll(items, answers);
  await svcRpc(ctx, 'record_exam', { p_exam_session: sessionId, p_answers: answers, p_result: result, p_auto: auto });
  return { submitted: true };
}
