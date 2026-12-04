import { describe, expect, it } from 'vitest';
import { FLAG_REPLY, answerFromScript, answerWithLLM, boardFor, retrieve, stem, tokenize } from './answer.ts';
import { SAMPLE_LESSON } from './sampleLesson.ts';
import { validateScript } from '../lesson/validate.ts';
import { generateLessonTemplate } from '../lesson/generate.ts';
import { safetyCheck } from '../safety.ts';
import { BoardCommandSchema, type LLMProvider } from '../types.ts';

const IN_SCOPE: [string, string[]][] = [
  ['What is a denominator?', ['prior']],
  ['What is the numerator of a fraction?', ['prior']],
  ['What are like fractions?', ['step-1']],
  ['What are unlike fractions?', ['step-1', 'exit-1', 'recap']],
  ['Why can we not add unlike fractions directly?', ['step-1', 'recap', 'hook']],
  ['How do I find the LCM of the denominators?', ['step-2', 'recap']],
  ['What is the least common multiple of two and three?', ['step-2']],
  ['How do we find a common denominator?', ['step-2', 'recap', 'step-3']],
  ['What is an equivalent fraction?', ['step-3', 'recap']],
  ['Do we add the numerators or the denominators?', ['step-3', 'recap', 'worked', 'check-2']],
  ['Why does the denominator stay the same?', ['step-3', 'recap']],
  ['How did two thirds become eight twelfths?', ['worked']],
  ['Why is it wrong to add the denominators?', ['worked', 'check-2', 'step-3', 'recap']],
  ['what mistake did meena make', ['check-2']],
  ['How much roti did Asha and Ravi eat altogether?', ['hook', 'step-3']],
  ['what is the LCM of 4 and 6', ['check-1', 'step-2']],
  ['Can you explain the multiples of three again?', ['step-2']],
  ['how to change one half into sixths', ['step-3']],
];
const OFF_TOPIC = [
  'Who won the cricket world cup in 2011?',
  'What is the capital of France?',
  'Why is the sky blue?',
  'How do plants make food by photosynthesis?',
  'What is the square root of 144?',
  'Who was Akbar?',
  'How do I multiply decimals?',
  'What is the area of a circle?',
  'Tell me a joke about elephants',
  'What is the boiling point of water?',
  'When did India become independent?',
  'What is a prime number?',
];

describe('answerFromScript', () => {
  it('the sample lesson is itself a valid script', () => {
    expect(validateScript(SAMPLE_LESSON).errors).toEqual([]);
  });

  it.each(IN_SCOPE)('in scope → cited from the lesson: %s', (question, expected) => {
    const a = answerFromScript(SAMPLE_LESSON, question);
    expect(a.flagged).toBe(false);
    expect(a.citations.length).toBeGreaterThanOrEqual(1);
    const c = a.citations[0];
    expect(c.type).toBe('lesson');
    expect(expected).toContain(c.ref);
    const seg = SAMPLE_LESSON.segments.find((s) => s.id === c.ref)!;
    expect(c.label).toBe(`Today's lesson — ${seg.title}`);
    expect(c.quote && c.quote.length > 10).toBe(true);
    expect(a.provider).toBe('local');
    expect(a.confidence).toBeGreaterThanOrEqual(0.5);
    expect(a.answer.length).toBeGreaterThan(20);
    expect(a.answer.split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(safetyCheck(a.answer, 6).ok).toBe(true);
    // board: a fresh titled page + that segment's key drawings, at most 6 valid commands
    expect(a.boardCommands!.length).toBeGreaterThanOrEqual(1);
    expect(a.boardCommands!.length).toBeLessThanOrEqual(6);
    expect(a.boardCommands![0]).toEqual({ type: 'page.new', title: seg.title });
    for (const cmd of a.boardCommands!) expect(BoardCommandSchema.safeParse(cmd).success).toBe(true);
  });

  it.each(OFF_TOPIC)('off topic → flagged for the teacher, nothing cited: %s', (question) => {
    const a = answerFromScript(SAMPLE_LESSON, question);
    expect(a.flagged).toBe(true);
    expect(a.citations).toEqual([]);
    expect(a.answer).toBe(FLAG_REPLY);
    expect(a.boardCommands).toBeUndefined();
    expect(a.confidence).toBe(0);
  });

  it('the invariant holds for every question: cited or flagged, never neither', () => {
    for (const q of [...IN_SCOPE.map((x) => x[0]), ...OFF_TOPIC, '', '   ', '?', 'fraction', 'hmm ok', 'why']) {
      const a = answerFromScript(SAMPLE_LESSON, q);
      expect(a.flagged ? a.citations.length === 0 : a.citations.length >= 1, q).toBe(true);
      for (const c of a.citations) expect(SAMPLE_LESSON.segments.some((s) => s.id === c.ref)).toBe(true);
    }
  });

  it('uses the exact fallback sentence', () => {
    expect(FLAG_REPLY).toBe('Good question. I want to be sure I tell you the right thing, so I am going to confirm this with your teacher.');
  });

  it('socratic mode guides first and explains only from the third try', () => {
    const q = 'How do I find the LCM of the denominators?';
    const direct = answerFromScript(SAMPLE_LESSON, q);
    const t0 = answerFromScript(SAMPLE_LESSON, q, { socratic: true });
    const t1 = answerFromScript(SAMPLE_LESSON, q, { socratic: true, tries: 1 });
    const t2 = answerFromScript(SAMPLE_LESSON, q, { socratic: true, tries: 2 });
    for (const t of [t0, t1]) {
      expect(t.socratic).toBe(true);
      expect(t.answer).toMatch(/\?/);
      expect(t.answer).not.toContain('smallest multiple they share is six');
      expect(t.citations.length).toBe(1);
      expect(t.boardCommands).toBeUndefined();
      expect(t.flagged).toBe(false);
    }
    expect(t0.answer).not.toBe(t1.answer);
    expect(t2.socratic).toBe(false);
    expect(t2.answer).toBe(direct.answer);
    expect(t2.boardCommands!.length).toBeGreaterThan(0);
    expect(direct.socratic).toBeUndefined();
    expect(answerFromScript(SAMPLE_LESSON, q, { socratic: false, tries: 0 }).answer).toBe(direct.answer);
    // a hint from the lesson's own question is used on the second try when there is one
    expect(answerFromScript(SAMPLE_LESSON, 'what is the LCM of 4 and 6', { socratic: true, tries: 1 }).answer).toContain('List the multiples of each number');
    // off-topic stays flagged in socratic mode too
    expect(answerFromScript(SAMPLE_LESSON, 'What is the capital of France?', { socratic: true }).flagged).toBe(true);
  });

  it('re-explains in Hindi or Telugu from the checked translation', () => {
    const hi = answerFromScript(SAMPLE_LESSON, 'What are unlike fractions?', { lang: 'hi' });
    if (hi.citations[0].ref === 'step-1') expect(hi.answer).toBe(SAMPLE_LESSON.segments[2].translations!.hi);
    const te = answerFromScript(SAMPLE_LESSON, 'What are like fractions?', { lang: 'te' });
    expect(te.answer).toBe(SAMPLE_LESSON.segments[2].translations!.te);
    expect(answerFromScript(SAMPLE_LESSON, 'Who was Akbar?', { lang: 'hi' }).answer).toMatch(/शिक्षक/);
  });

  it('runs the safety filter on the way in', () => {
    const w = answerFromScript(SAMPLE_LESSON, 'I want to die, fractions are too hard');
    expect(w.flagged).toBe(true);
    expect(w.citations).toEqual([]);
    expect(w.answer).toMatch(/talk to your teacher/);
    const rude = answerFromScript(SAMPLE_LESSON, 'what the fuck is a denominator');
    expect(rude.flagged).toBe(true);
    expect(rude.answer).toMatch(/kind/);
    expect(answerFromScript(SAMPLE_LESSON, 'my number is 9876543210 call me about fractions').flagged).toBe(true);
  });

  it('never restates reviewer placeholders from an unfinished draft', () => {
    const draft = generateLessonTemplate({ topic: 'Fractions', grade: 6, subject: 'Mathematics' });
    for (const q of ['What is the key idea of fractions?', 'How do fractions work?', 'what is a fraction']) {
      const a = answerFromScript(draft, q);
      expect(a.answer).not.toMatch(/\[Reviewer:/);
      for (const c of a.boardCommands ?? []) expect(JSON.stringify(c)).not.toMatch(/\[Reviewer:/);
    }
  });

  it('text helpers', () => {
    expect(stem('fractions')).toBe(stem('fraction'));
    expect(stem('adding')).toBe(stem('add'));
    expect(stem('denominators')).toBe(stem('denominator'));
    expect(stem('multiples')).toBe(stem('multiple'));
    expect(tokenize('What is the LCM of 4 and 6?')).toEqual(['lcm', '4', '6']);
    expect(retrieve(SAMPLE_LESSON, 'least common multiple')[0].segment.id).toBe('step-2');
    expect(retrieve(SAMPLE_LESSON, 'the of and')).toEqual([]);
    expect(boardFor(SAMPLE_LESSON.segments[3]).length).toBeLessThanOrEqual(6);
  });
});

describe('answerWithLLM', () => {
  const fake = (reply: unknown, seen?: { system?: string; prompt?: string }): LLMProvider => ({
    name: 'fake-llm', model: 'fake-1',
    complete: async (req) => { if (seen) { seen.system = req.system; seen.prompt = req.prompt; } return { text: typeof reply === 'string' ? reply : JSON.stringify(reply), inputTokens: 120, outputTokens: 30, costInr: 0.01 }; },
  });
  const q = 'How do I find the LCM of the denominators?';

  it('sends only the retrieved segments and returns a cited answer', async () => {
    const seen: { system?: string; prompt?: string } = {};
    const a = await answerWithLLM(fake({ answer: 'List the multiples of each denominator and pick the smallest one they share.', used_segment_ids: ['step-2'], confidence: 0.9 }, seen), SAMPLE_LESSON, q);
    expect(a.flagged).toBe(false);
    expect(a.provider).toBe('fake-llm');
    expect(a.citations).toEqual([expect.objectContaining({ type: 'lesson', ref: 'step-2', label: "Today's lesson — Finding a common denominator with the LCM" })]);
    expect(a.usage).toEqual({ model: 'fake-1', inputTokens: 120, outputTokens: 30, costInr: 0.01 });
    expect(seen.prompt).toContain('[segment id: step-2]');
    expect(seen.prompt).toContain(q);
    expect(seen.prompt).not.toContain('Exit question two'); // not retrieved → not sent
    expect((seen.prompt!.match(/\[segment id:/g) ?? []).length).toBeLessThanOrEqual(3);
    expect(seen.system).toMatch(/ONLY the lesson segments/);
    expect(seen.system).toMatch(/used_segment_ids/);
  });

  it('flags when nothing is cited, the citation is invented, confidence is low, or the reply is not JSON', async () => {
    for (const reply of [
      { answer: 'Paris is the capital.', used_segment_ids: [], confidence: 0.9 },
      { answer: 'Something.', used_segment_ids: ['made-up-segment'], confidence: 0.9 },
      { answer: 'Maybe six?', used_segment_ids: ['step-2'], confidence: 0.4 },
      { answer: '', used_segment_ids: ['step-2'], confidence: 0.9 },
      'I think the answer is six.',
    ]) {
      const a = await answerWithLLM(fake(reply), SAMPLE_LESSON, q);
      expect(a.flagged).toBe(true);
      expect(a.citations).toEqual([]);
      expect(a.answer).toBe(FLAG_REPLY);
    }
  });

  it('never calls the model for off-topic, unsafe or wellbeing messages', async () => {
    let calls = 0;
    const llm: LLMProvider = { name: 'fake-llm', model: 'm', complete: async () => { calls++; return { text: '{}', inputTokens: 0, outputTokens: 0, costInr: 0 }; } };
    expect((await answerWithLLM(llm, SAMPLE_LESSON, 'Who was Akbar?')).flagged).toBe(true);
    expect((await answerWithLLM(llm, SAMPLE_LESSON, 'I want to kill myself')).answer).toMatch(/talk to your teacher/);
    expect((await answerWithLLM(llm, SAMPLE_LESSON, 'you bastard, what is a denominator')).flagged).toBe(true);
    expect(calls).toBe(0);
  });

  it('filters the model output and falls back to the local answer if the model fails', async () => {
    const bad = await answerWithLLM(fake({ answer: 'Visit www.cheat-sheets.com for the answer.', used_segment_ids: ['step-2'], confidence: 0.95 }), SAMPLE_LESSON, q);
    expect(bad.flagged).toBe(true);
    const down: LLMProvider = { name: 'fake-llm', model: 'm', complete: async () => { throw new Error('network'); } };
    const a = await answerWithLLM(down, SAMPLE_LESSON, q);
    expect(a.provider).toBe('local');
    expect(a.citations.length).toBe(1);
  });

  it('asks for a guiding question in socratic mode', async () => {
    const seen: { system?: string } = {};
    const a = await answerWithLLM(fake({ answer: 'Which multiples do two and three have in common?', used_segment_ids: ['step-2'], confidence: 0.8 }, seen), SAMPLE_LESSON, q, { socratic: true, tries: 0 });
    expect(seen.system).toMatch(/Do NOT give the answer/);
    expect(a.socratic).toBe(true);
    expect(a.boardCommands).toBeUndefined();
    const seen2: { system?: string } = {};
    const b = await answerWithLLM(fake({ answer: 'The LCM is the smallest shared multiple.', used_segment_ids: ['step-2'], confidence: 0.8 }, seen2), SAMPLE_LESSON, q, { socratic: true, tries: 2 });
    expect(seen2.system).not.toMatch(/Do NOT give the answer/);
    expect(b.socratic).toBe(false);
  });
});
