import { describe, expect, it } from 'vitest';
import { BOARD_COMMAND_TYPES, BoardCommandSchema, type LessonScript, type Question } from '../../shared/types';
import {
  PASS_MARK, SELF_CHECK, bestLessonFor, buildSyllabusTree, commandTemplate, copyScript, coverage, coverageTotal, moveItem, newSegment, quizCorrect, quizPick,
  quizScore, reviewActions, rubricFeedback, timingProblems, trainingStatus, uniqueId, wordList, worksheetItems, type SyllabusLike,
} from './lib';

const node = (id: string, kind: SyllabusLike['kind'], parent: string | null, seq: number, extra: Partial<SyllabusLike> = {}): SyllabusLike =>
  ({ id, kind, parent_id: parent, seq, name: id, subject: 'Mathematics', grade: 6, ...extra });

describe('syllabus tree', () => {
  const nodes = [
    node('t2', 'topic', 'c1', 2), node('c2', 'chapter', null, 2), node('s1', 'skill', 't1', 1), node('t1', 'topic', 'c1', 1),
    node('c1', 'chapter', null, 1), node('t3', 'topic', 'c2', 1),
  ];
  it('nests chapter → topic → skill by parent_id, ordered by seq', () => {
    const tree = buildSyllabusTree(nodes);
    expect(tree.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(tree[0].children.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(tree[0].children[0].children.map((s) => s.id)).toEqual(['s1']);
    expect(tree[1].children.map((t) => t.id)).toEqual(['t3']);
  });
  it('keeps a node whose parent is missing (as a root) and survives a self-parent', () => {
    const tree = buildSyllabusTree([node('orphan', 'topic', 'gone', 1), node('loop', 'topic', 'loop', 2)]);
    expect(tree.map((n) => n.id)).toEqual(['orphan', 'loop']);
  });
  it('does not change the rows it was given', () => {
    const copy = JSON.parse(JSON.stringify(nodes));
    buildSyllabusTree(nodes);
    expect(nodes).toEqual(copy);
  });
});

describe('lesson coverage', () => {
  const nodes = [
    node('c1', 'chapter', null, 1), node('t1', 'topic', 'c1', 1), node('t2', 'topic', 'c1', 2), node('s1', 'skill', 't1', 1),
    node('p1', 'topic', null, 1, { subject: 'Science' }), node('m7', 'topic', null, 1, { grade: 7 }),
  ];
  const scripts = [
    { id: 'a', node_id: 't1', status: 'checked' }, { id: 'b', node_id: 't1', status: 'draft' }, { id: 'c', node_id: 't2', status: 'in_review' },
    { id: 'd', node_id: null, status: 'checked' }, { id: 'e', node_id: 'p1', status: 'retired' },
  ];
  it('counts only topics, and only those with a checked lesson', () => {
    const cov = coverage(nodes, scripts);
    expect(cov.map((c) => [c.grade, c.subject, c.checked, c.total])).toEqual([[6, 'Mathematics', 1, 2], [6, 'Science', 0, 1], [7, 'Mathematics', 0, 1]]);
    expect(cov[0].share).toBe(0.5);
    expect(coverageTotal(cov)).toEqual({ total: 4, checked: 1, share: 0.25 });
  });
  it('gives zero share when there are no topics', () => {
    expect(coverage([], scripts)).toEqual([]);
    expect(coverageTotal([])).toEqual({ total: 0, checked: 0, share: 0 });
  });
  it('picks the most advanced lesson for a topic', () => {
    expect(bestLessonFor('t1', scripts)?.id).toBe('a');
    expect(bestLessonFor('t2', scripts)?.id).toBe('c');
    expect(bestLessonFor('nope', scripts)).toBeNull();
  });
});

describe('review buttons', () => {
  const base = { status: 'draft', shared: false, isReviewer: false, checksOk: true, dirty: false };
  it('a draft can be submitted only when saved and the checks pass', () => {
    expect(reviewActions(base)).toMatchObject({ submit: true, submitWhy: '', approve: false, reject: false });
    expect(reviewActions({ ...base, checksOk: false }).submitWhy).toMatch(/checks/);
    expect(reviewActions({ ...base, dirty: true }).submitWhy).toMatch(/Save/);
  });
  it('only a reviewer can mark as checked or send back', () => {
    const inReview = { ...base, status: 'in_review' };
    expect(reviewActions(inReview)).toMatchObject({ submit: false, approve: false, reject: false, retire: false });
    expect(reviewActions({ ...inReview, isReviewer: true })).toMatchObject({ approve: true, reject: true, retire: true });
    expect(reviewActions({ ...inReview, isReviewer: true, dirty: true }).approve).toBe(false);
  });
  it('shared library lessons offer no review buttons; retired lessons cannot be retired again', () => {
    expect(reviewActions({ ...base, shared: true, isReviewer: true })).toEqual({ submit: false, submitWhy: '', approve: false, reject: false, retire: false });
    expect(reviewActions({ ...base, status: 'retired', isReviewer: true }).retire).toBe(false);
    expect(reviewActions({ ...base, status: 'checked', isReviewer: true })).toMatchObject({ submit: false, approve: false, retire: true });
  });
});

describe('script editing helpers', () => {
  it('moveItem swaps neighbours and ignores moves off the end', () => {
    const l = ['a', 'b', 'c'];
    expect(moveItem(l, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(l, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(l, 0, -1)).toBe(l);
    expect(moveItem(l, 2, 1)).toBe(l);
    expect(l).toEqual(['a', 'b', 'c']);
  });
  it('uniqueId and newSegment never reuse an id', () => {
    expect(uniqueId('q', ['q1', 'q2', 'q4'])).toBe('q3');
    const seg = newSegment('check', ['s1', 's2']);
    expect(seg).toMatchObject({ id: 's3', kind: 'check', narration: '', commands: [] });
  });
  it('counts words the way the narration clock does', () => {
    expect(wordList('  Half of  a\nroti ')).toEqual(['Half', 'of', 'a', 'roti']);
    expect(wordList('')).toEqual([]);
  });
  it('flags commands timed past the last word', () => {
    expect(timingProblems('one two three', [{ at: 0 }, { at: 2 }])).toEqual([]);
    expect(timingProblems('one two three', [{ at: 3 }])[0]).toMatch(/only 3 words/);
    expect(timingProblems('one two', [{ at: -1 }, { at: 1.5 }])).toHaveLength(2);
  });
  it('every add-command template is a valid board command', () => {
    for (const t of BOARD_COMMAND_TYPES) {
      const r = BoardCommandSchema.safeParse(commandTemplate(t));
      expect(r.success, `${t}: ${r.success ? '' : JSON.stringify(r.error.issues)}`).toBe(true);
    }
  });
  it('a school copy is deep: editing it leaves the shared lesson alone', () => {
    const script = { v: 1, title: 'Fractions', segments: [{ id: 's1', kind: 'step', title: 'A', narration: 'x', commands: [] }], questions: {}, recap: { points: ['p'] } } as unknown as LessonScript;
    const c = copyScript(script, 'Fractions (school copy)');
    c.segments[0].title = 'changed'; c.recap.points.push('q');
    expect(c.title).toBe('Fractions (school copy)');
    expect(script.title).toBe('Fractions'); expect(script.segments[0].title).toBe('A'); expect(script.recap.points).toEqual(['p']);
  });
  it('worksheet questions resolve from the worksheet bank first, then the lesson', () => {
    const q = (id: string, text: string): Question => ({ id, type: 'short', text, marks: 1 });
    const script = { worksheets: { support: ['w1', 'q1', 'gone'], core: [], stretch: [] }, worksheetQuestions: { w1: q('w1', 'ws'), q1: q('q1', 'ws wins') }, questions: { q1: q('q1', 'lesson') } } as unknown as LessonScript;
    expect(worksheetItems(script, 'support').map((x) => x.q?.text ?? null)).toEqual(['ws', 'ws wins', null]);
    expect(worksheetItems(script, 'stretch')).toEqual([]);
    expect(worksheetItems({} as LessonScript, 'core')).toEqual([]);
  });
});

describe('teacher upskilling', () => {
  const qs: Record<string, Question> = {
    a: { id: 'a', type: 'long', text: 'Explain', answer: 'x', marks: 5 },
    b: { id: 'b', type: 'mcq', text: 'Pick', options: ['1/2', '1/3'], answer: '1/2', marks: 1 },
    c: { id: 'c', type: 'numeric', text: 'How many', answer: '0.5', marks: 1 },
    d: { id: 'd', type: 'short', text: 'Name it', answer: 'Numerator|top number', marks: 1 },
    e: { id: 'e', type: 'short', text: 'No key', marks: 1 },
    f: { id: 'f', type: 'mcq', text: '', options: [], answer: 'x', marks: 1 },
  };
  it('picks up to five questions that can be marked, auto-markable first', () => {
    expect(quizPick(qs, 5).map((q) => q.id)).toEqual(['b', 'c', 'd', 'a']);
    expect(quizPick(qs, 2).map((q) => q.id)).toEqual(['b', 'c']);
    expect(quizPick(undefined)).toEqual([]);
  });
  it('marks answers forgivingly', () => {
    expect(quizCorrect(qs.b, '1/2')).toBe(true);
    expect(quizCorrect(qs.b, '1/3')).toBe(false);
    expect(quizCorrect(qs.c, ' .50 ')).toBe(true);
    expect(quizCorrect(qs.c, '0.51')).toBe(false);
    expect(quizCorrect(qs.d, '  TOP   number')).toBe(true);
    expect(quizCorrect(qs.d, undefined)).toBe(false);
    expect(quizCorrect(qs.e, 'anything')).toBe(false);
  });
  it('scores 0..1 and applies the 80% pass mark', () => {
    const quiz = quizPick(qs, 5);
    const score = quizScore(quiz, { b: '1/2', c: '0.5', d: 'numerator', a: 'wrong' });
    expect(score).toBe(0.75);
    expect(quizScore([], {})).toBe(0);
    expect(PASS_MARK).toBe(0.8);
    expect(trainingStatus({ practised: false, quizScore: null })).toBe('watching');
    expect(trainingStatus({ practised: true, quizScore: null })).toBe('practised');
    expect(trainingStatus({ practised: true, quizScore: 0.75 })).toBe('practised');
    expect(trainingStatus({ practised: false, quizScore: 0.8 })).toBe('passed');
  });
  it('writes feedback from the self-check alone', () => {
    const all = Object.fromEntries(SELF_CHECK.map((r) => [r.id, true]));
    expect(rubricFeedback(all)).toMatch(/all five/);
    const some = rubricFeedback({ hook: true, board: true, pace: true }, 'ok');
    expect(some).toMatch(/3 of 5/); expect(some).toMatch(/Next time:/); expect(some).toMatch(/fuller self-note/);
    expect(rubricFeedback({})).toMatch(/0 of 5/);
    expect(rubricFeedback({}).split('\n').filter((l) => l.startsWith('Next time'))).toHaveLength(5);
  });
});
