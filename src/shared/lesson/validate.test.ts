import { describe, expect, it } from 'vitest';
import { validateScript } from './validate.ts';
import { generateLessonTemplate } from './generate.ts';
import { SAMPLE_LESSON } from '../tutor/sampleLesson.ts';
import type { LessonScript } from '../types.ts';

const fresh = (): LessonScript => JSON.parse(JSON.stringify(SAMPLE_LESSON));
const errorsOf = (mutate: (s: any) => void): string[] => { const s = fresh(); mutate(s); return validateScript(s).errors; };
const has = (errors: string[], re: RegExp) => errors.some((e) => re.test(e));

describe('validateScript', () => {
  it('passes the sample lesson and the generated template with zero errors', () => {
    const a = validateScript(SAMPLE_LESSON);
    expect(a.errors).toEqual([]);
    expect(a.ok).toBe(true);
    const b = validateScript(generateLessonTemplate({ topic: 'Fractions', grade: 6, subject: 'Mathematics' }));
    expect(b.errors).toEqual([]);
    expect(b.ok).toBe(true);
  });

  it('reports stats: segments, commands, words, minutes (150 wpm + 40 s per question)', () => {
    const r = validateScript(SAMPLE_LESSON);
    expect(r.stats.segments).toBe(13);
    expect(r.stats.commands).toBeGreaterThan(30);
    const words = SAMPLE_LESSON.segments.reduce((n, s) => n + s.narration.trim().split(/\s+/).length, 0);
    expect(r.stats.words).toBe(words);
    expect(r.stats.minutes).toBeCloseTo(Math.round((words / 150 + (7 * 40) / 60) * 10) / 10, 5);
  });

  it('rejects things that are not a lesson script', () => {
    expect(validateScript(null).ok).toBe(false);
    expect(validateScript('hello').ok).toBe(false);
    expect(validateScript([]).ok).toBe(false);
    const r = validateScript({ v: 2, title: 'x' });
    expect(r.ok).toBe(false);
    expect(has(r.errors, /Wrong shape/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[0].kind = 'intro'; }), /Wrong shape — segments\[0\]\.kind/)).toBe(true);
    expect(has(errorsOf((s) => { delete s.recap; }), /Wrong shape — recap/)).toBe(true);
  });

  it('catches invalid board commands', () => {
    expect(has(errorsOf((s) => { s.segments[0].commands.push({ at: 1, cmd: { type: 'laser.show', at: [1, 2] } }); }), /invalid board command "laser.show"/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[0].commands.push({ at: 1, cmd: { type: 'text.write', at: [1, 2] } }); }), /invalid board command "text.write"/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[2].alt[0].commands.push({ at: 0, cmd: { type: 'numberline', at: [0, 0] } }); }), /alternative 1 command .* invalid board command/)).toBe(true);
  });

  it('catches "at" outside the narration (but allows at === word count)', () => {
    const count = SAMPLE_LESSON.segments[0].narration.trim().split(/\s+/).length;
    expect(errorsOf((s) => { s.segments[0].commands[2].at = count; })).toEqual([]);
    expect(has(errorsOf((s) => { s.segments[0].commands[2].at = count + 1; }), /"at" is \d+, but the narration has \d+ words/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[0].commands[2].at = -1; }), /"at" is -1/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[0].commands[2].at = 2.5; }), /"at" is 2.5/)).toBe(true);
  });

  it('catches missing structure', () => {
    const drop = (kind: string) => (s: any) => { s.segments = s.segments.filter((g: any) => g.kind !== kind); };
    expect(has(errorsOf(drop('hook')), /needs a hook/)).toBe(true);
    expect(has(errorsOf(drop('prior')), /prior-knowledge check/)).toBe(true);
    expect(has(errorsOf(drop('worked')), /worked example/)).toBe(true);
    expect(has(errorsOf(drop('you_try')), /"you try"/)).toBe(true);
    expect(has(errorsOf(drop('check')), /check-for-understanding/)).toBe(true);
    expect(has(errorsOf(drop('recap')), /needs a recap/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments = s.segments.filter((g: any) => g.id !== 'exit-3'); }), /3 exit-ticket segments .*found 2/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments = s.segments.filter((g: any) => g.id !== 'step-3'); }), /at least 3 teaching steps \(found 2\)/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[2].alt.pop(); }), /Step "step-1": needs 2 alternative explanations \(found 1\)/)).toBe(true);
    expect(has(errorsOf((s) => { delete s.segments[1].question; }), /prior segment needs a question id/)).toBe(true);
  });

  it('catches missing question ids and bad answers', () => {
    expect(has(errorsOf((s) => { s.segments[1].question = 'nope'; }), /question id "nope" is not in the lesson/)).toBe(true);
    expect(has(errorsOf((s) => { s.questions['q-prior'].answer = '9'; }), /answer "9" is not one of the options/)).toBe(true);
    expect(has(errorsOf((s) => { s.questions['q-exit-2'].answer = 'fifteen'; }), /numeric answer "fifteen" is not a number/)).toBe(true);
    expect(has(errorsOf((s) => { delete s.questions['q-you-try'].rubric; }), /step-by-step question needs a marking rubric/)).toBe(true);
    expect(has(errorsOf((s) => { s.questions['q-prior'].id = 'other'; }), /id must match its key/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[4].commands[1].cmd.questionId = 'ghost'; }), /poll.show uses question "ghost"/)).toBe(true);
  });

  it('catches worksheet ids that do not exist', () => {
    expect(has(errorsOf((s) => { s.worksheets.core.push('ws-missing'); }), /Worksheet \(core\): question id "ws-missing" is missing/)).toBe(true);
  });

  it('catches targets that were never drawn earlier, and duplicate segment ids', () => {
    expect(has(errorsOf((s) => { s.segments[0].commands.push({ at: 5, cmd: { type: 'highlight', target: 'ghost' } }); }), /highlight targets "ghost"/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[0].commands.push({ at: 5, cmd: { type: 'erase', target: 's3-c' } }); }), /erase targets "s3-c"/)).toBe(true); // drawn later, not earlier
    expect(has(errorsOf((s) => { s.segments[0].commands[2].at = 1; }), /underline targets "hook-q"/)).toBe(true); // fires before the text is written
    expect(has(errorsOf((s) => { s.segments[3].id = 'step-1'; }), /Duplicate segment id "step-1"/)).toBe(true);
  });

  it('catches safety problems anywhere in the script', () => {
    expect(has(errorsOf((s) => { s.segments[0].narration += ' Call me on 9876543210.'; }), /child-safety check \(contact\)/)).toBe(true);
    expect(has(errorsOf((s) => { s.questions['q-prior'].explain = 'See www.example.com for more.'; }), /child-safety check \(link\)/)).toBe(true);
    expect(has(errorsOf((s) => { s.segments[2].commands[1].cmd.content = 'you idiot bastard'; }), /board text failed the child-safety check/)).toBe(true);
  });

  it('gives warnings (not errors) for style problems', () => {
    const warn = (mutate: (s: any) => void) => { const s = fresh(); mutate(s); const r = validateScript(s); expect(r.errors).toEqual([]); return r.warnings; };
    expect(has(warn((s) => { s.segments[0].narration = 'Hello class.'; s.segments[0].commands = []; }), /narration is short \(2 words\)/)).toBe(true);
    expect(has(warn((s) => { s.segments[6].narration = Array(170).fill('word').join(' '); }), /narration is long \(170 words\)/)).toBe(true);
    expect(has(warn((s) => { delete s.segments[2].translations; }), /no Hindi \/ Telugu/)).toBe(true);
    expect(has(warn((s) => { delete s.segments[2].sources; }), /no source/)).toBe(true);
    expect(has(warn((s) => { s.worksheets.support.pop(); }), /Worksheet \(support\): 3 questions/)).toBe(true);
    expect(has(warn((s) => { s.segments[0].commands[1].cmd.at = [1700, 200]; }), /outside the 1600×900 board/)).toBe(true);
    expect(has(warn((s) => { s.segments = s.segments.map((g: any) => ({ ...g })); }), /shorter than 8/)).toBe(true);
    const long = warn((s) => { for (const g of s.segments) if (g.kind === 'step' || g.kind === 'worked' || g.kind === 'hook' || g.kind === 'recap') g.narration = Array(8).fill(g.narration).join(' '); for (const g of s.segments) if (g.kind === 'step') g.alt = g.alt; });
    expect(has(long, /longer than one 45-minute period|narration is long/)).toBe(true);
  });
});
