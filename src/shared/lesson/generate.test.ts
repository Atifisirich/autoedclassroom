import { describe, expect, it } from 'vitest';
import { countPlaceholders, extractJson, generateLessonTemplate, lessonPrompt, parseLessonJson, LessonParseError, wordIndex } from './generate.ts';
import { validateScript } from './validate.ts';
import { BoardCommandSchema } from '../types.ts';
import { SAMPLE_LESSON } from '../tutor/sampleLesson.ts';

const TOPICS: { topic: string; grade: number; subject: string; chapter?: string; nodeId?: string }[] = [
  { topic: 'Fractions', grade: 6, subject: 'Mathematics', chapter: 'Fractions' },
  { topic: 'Integers', grade: 7, subject: 'Mathematics', nodeId: 'node-123' },
  { topic: 'Linear equations in one variable', grade: 8, subject: 'Maths' },
  { topic: 'Photosynthesis', grade: 7, subject: 'Science', chapter: 'Nutrition in Plants' },
  { topic: 'Reproduction in animals', grade: 8, subject: 'Science' },
  { topic: 'The Mughal Empire', grade: 7, subject: 'Social Science' },
  { topic: 'Nouns and pronouns', grade: 6, subject: 'English' },
  { topic: 'Motion and measurement of distances', grade: 6, subject: 'Science' },
  { topic: 'Water: a precious resource', grade: 7, subject: 'Science' },
  { topic: 'Democracy & "equality" <in India>', grade: 8, subject: 'Civics' },
];

describe('generateLessonTemplate', () => {
  it.each(TOPICS)('makes a valid draft for "$topic"', (p) => {
    const script = generateLessonTemplate(p);
    const checks = validateScript(script);
    expect(checks.errors).toEqual([]);
    expect(checks.ok).toBe(true);
    expect(script.grade).toBe(p.grade);
    expect(script.board).toBe('CBSE');
    expect(script.title).toContain(p.topic);
    // structure
    const kinds = script.segments.map((s) => s.kind);
    expect(kinds.filter((k) => k === 'step').length).toBe(3);
    expect(kinds.filter((k) => k === 'exit').length).toBe(3);
    expect(kinds[0]).toBe('hook');
    // three worksheet levels, four questions each, all defined
    for (const level of ['support', 'core', 'stretch'] as const) {
      expect(script.worksheets![level].length).toBe(4);
      for (const id of script.worksheets![level]) expect(script.worksheetQuestions![id]).toBeTruthy();
    }
    // every command is a valid board command inside the board
    for (const seg of script.segments) for (const c of [...seg.commands, ...(seg.alt ?? []).flatMap((a) => a.commands)]) expect(BoardCommandSchema.safeParse(c.cmd).success).toBe(true);
    expect(checks.warnings.some((w) => /outside the 1600×900/.test(w))).toBe(false);
  });

  it('marks everything the reviewer must write, and never invents content', () => {
    const script = generateLessonTemplate({ topic: 'Photosynthesis', grade: 7, subject: 'Science' });
    expect(countPlaceholders(script)).toBeGreaterThan(40);
    expect(JSON.stringify(script)).toContain('[Reviewer: add the key idea of Photosynthesis here]');
    for (const seg of script.segments.filter((s) => s.kind === 'step' || s.kind === 'worked' || s.kind === 'hook')) expect(seg.narration).toContain('[Reviewer:');
    for (const q of Object.values(script.questions)) expect(q.text.startsWith('[Reviewer:')).toBe(true);
    // subject facts would show up as these words; the template must not contain them
    expect(JSON.stringify(script)).not.toMatch(/chlorophyll|sunlight|carbon dioxide|oxygen/i);
    expect(validateScript(script).warnings.some((w) => /reviewer placeholder/.test(w))).toBe(true);
    expect(countPlaceholders(SAMPLE_LESSON)).toBe(0);
  });

  it('uses the syllabus node as the source when one is given', () => {
    const script = generateLessonTemplate({ topic: 'Integers', grade: 7, subject: 'Mathematics', nodeId: 'node-123' });
    expect(script.skills[0].nodeId).toBe('node-123');
    expect(script.segments.find((s) => s.id === 'step-1')!.sources).toEqual([{ type: 'syllabus', ref: 'node-123', label: 'Integers' }]);
    expect(script.questions['q-you-try'].type).toBe('steps');
  });

  it('wordIndex points at the word where a phrase starts', () => {
    expect(wordIndex('one two three four', 'three')).toBe(2);
    expect(wordIndex('one two three four', 'one')).toBe(0);
    expect(wordIndex('one two', 'zzz')).toBe(0);
  });
});

describe('lessonPrompt', () => {
  it('asks for the schema, the teaching sequence, Indian context, translations, word indexes and layout', () => {
    const { system, prompt } = lessonPrompt({ topic: 'Fractions', grade: 6, subject: 'Mathematics', nodeId: 'n1' });
    expect(system).toMatch(/JSON/);
    expect(system).toMatch(/Class 6/);
    for (const needle of ['LessonScript', '"segments"', 'hook', 'you_try', 'exit', '"alt"', 'translations', 'Devanagari', 'Telugu', '0-based index', '1600×900', 'rupees', 'worksheets', 'text.write', 'numberline', 'rubric', 'n1', 'Fractions']) expect(prompt).toContain(needle);
  });
});

describe('parseLessonJson', () => {
  const json = JSON.stringify(SAMPLE_LESSON);
  it('reads plain JSON, fenced JSON and JSON with chatter around it', () => {
    expect(parseLessonJson(json).title).toBe(SAMPLE_LESSON.title);
    expect(parseLessonJson('Here is your lesson:\n```json\n' + json + '\n```\nHope it helps!').segments.length).toBe(13);
    expect(parseLessonJson('Sure! ' + json + ' Let me know.').segments.length).toBe(13);
    expect(parseLessonJson(JSON.stringify({ lesson: SAMPLE_LESSON })).segments.length).toBe(13);
  });
  it('repairs small slips: trailing commas, missing v/language/ids, numeric answers, letter answers, out-of-range "at"', () => {
    const loose: any = JSON.parse(json);
    delete loose.v; delete loose.language;
    for (const q of Object.values<any>(loose.questions)) delete q.id;
    loose.questions['q-exit-2'].answer = 15;
    loose.questions['q-prior'].answer = 'A';
    loose.segments[0].commands[2].at = 999;
    loose.grade = 'Class 6';
    const text = JSON.stringify(loose, null, 1).replace(/\n(\s*)\}/g, ',\n$1}').replace(/\{,/g, '{');
    const script = parseLessonJson(text);
    expect(script.v).toBe(1);
    expect(script.language).toBe('en');
    expect(script.grade).toBe(6);
    expect(script.questions['q-prior'].id).toBe('q-prior');
    expect(script.questions['q-prior'].answer).toBe('8');
    expect(script.questions['q-exit-2'].answer).toBe('15');
    expect(validateScript(script).ok).toBe(true);
  });
  it('closes a reply that was cut off at the end only if the result is still a valid lesson', () => {
    expect(() => parseLessonJson(json.slice(0, Math.floor(json.length / 2)))).toThrow(LessonParseError);
    expect(parseLessonJson(json.slice(0, json.length - 1)).title).toBe(SAMPLE_LESSON.title);
  });
  it('gives readable errors', () => {
    expect(() => parseLessonJson('I am sorry, I cannot do that.')).toThrow(/no JSON object/);
    expect(() => parseLessonJson('{"title": "x", "segments": [}')).toThrow(/JSON is broken|problem/);
    try { parseLessonJson(JSON.stringify({ ...SAMPLE_LESSON, segments: SAMPLE_LESSON.segments.slice(0, 4) })); expect.unreachable(); }
    catch (e) { expect(e).toBeInstanceOf(LessonParseError); expect((e as LessonParseError).errors.length).toBeGreaterThan(3); expect((e as Error).message).toMatch(/The lesson draft has \d+ problems:\n- /); }
  });
  it('extractJson ignores braces inside strings', () => {
    expect(extractJson('x {"a": "}{", "b": {"c": 1}} y')).toBe('{"a": "}{", "b": {"c": 1}}');
    expect(extractJson('nothing here')).toBeNull();
  });
});
