// Lesson drafting.
//  • generateLessonTemplate — works with no vendor keys: a structurally complete draft with clearly marked
//    "[Reviewer: …]" placeholders. It never invents facts; a human reviewer fills in the content.
//  • lessonPrompt / parseLessonJson — the LLM path: the prompt that asks for a LessonScript and the tolerant
//    reader that extracts, repairs and validates the reply.
// Pure TypeScript — runs in the browser, in tests and in Deno.
import { BOARD_COMMAND_TYPES, BOARD_H, BOARD_W, words, type BoardCommandInput, type LessonScript, type Question, type Segment, type TimedCommand } from '../types.ts';
import { countPlaceholders, validateScript } from './validate.ts';

export interface LessonParams { topic: string; chapter?: string; grade: number; subject: string; board?: string; nodeId?: string }

export const PLACEHOLDER = '[Reviewer:';
const R = (what: string) => `[Reviewer: ${what}]`;
const clean = (s: unknown, fallback: string) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t || fallback; };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'topic';
const isMaths = (subject: string) => /math/i.test(subject);

/** Index of the word where `phrase` starts in `narration` (0 when it is not found). */
export function wordIndex(narration: string, phrase: string): number {
  const i = narration.indexOf(phrase);
  if (i < 0) return 0;
  return Math.min(words(narration.slice(0, i)).length, words(narration).length);
}
const cmdAt = (narration: string, phrase: string | null, cmd: BoardCommandInput): TimedCommand => ({ at: phrase === null ? 0 : wordIndex(narration, phrase), cmd });

export function generateLessonTemplate(p: LessonParams): LessonScript {
  const topic = clean(p.topic, 'this topic');
  const subject = clean(p.subject, 'General');
  const board = clean(p.board, 'CBSE');
  const grade = Number.isFinite(Number(p.grade)) ? Number(p.grade) : 6;
  const chapter = p.chapter ? clean(p.chapter, '') : '';
  const maths = isMaths(subject);
  const skillId = `skill-${slug(topic)}`;
  const sources: Segment['sources'] = p.nodeId ? [{ type: 'syllabus', ref: p.nodeId, label: chapter || topic }] : undefined;
  const src = sources ? { sources } : {};

  const questions: Record<string, Question> = {};
  const mcq = (id: string, about: string, marks = 1): Question => ({
    id, type: 'mcq', text: R(`write a multiple-choice question that ${about}`),
    options: [R('correct option'), R('wrong option 1 — a common mistake'), R('wrong option 2'), R('wrong option 3')],
    answer: R('correct option'), hint: R('add a one-line hint'), explain: R('explain why the correct option is right'), skill: skillId, marks,
  });
  const short = (id: string, about: string, marks = 1): Question => ({
    id, type: 'short', text: R(`write a one-word or one-line question that ${about}`), answer: R('accepted answer; use | between alternatives'),
    hint: R('add a one-line hint'), explain: R('explain the answer in one line'), skill: skillId, marks,
  });
  const stepsQ = (id: string, about: string, marks = 3): Question => ({
    id, type: 'steps', text: R(`write a problem that ${about} and needs working`), answer: R('final answer, e.g. x = 4'),
    rubric: [
      { step: R('name the first step'), marks: 1, expect: R('expected line for step 1, e.g. 2x = 8') },
      { step: R('name the second step'), marks: 1, expect: R('expected line for step 2') },
      { step: 'Final answer', marks: marks - 2, expect: R('final answer, e.g. x = 4') },
    ],
    hint: R('add a one-line hint'), explain: R('show the full working'), skill: skillId, marks,
  });
  const longQ = (id: string, about: string, marks = 4): Question => ({
    id, type: 'long', text: R(`write a question that ${about} and needs a paragraph answer`),
    rubric: [{ step: R('first idea the answer must contain'), marks: 2, expect: R('key words for idea 1, comma separated') }, { step: R('second idea the answer must contain'), marks: 2, expect: R('key words for idea 2, comma separated') }],
    skill: skillId, marks,
  });
  const add = (q: Question) => { questions[q.id] = q; return q.id; };

  const segments: Segment[] = [];
  const heading = (id: string, text: string, y = 60): BoardCommandInput => ({ type: 'text.write', id, content: text, at: [80, y], style: 'print', size: 52, colour: 'blue', width: 1400 });
  const line = (id: string, text: string, y: number, colour: 'ink' | 'green' | 'orange' | 'purple' = 'ink'): BoardCommandInput => ({ type: 'text.write', id, content: text, at: [100, y], size: 40, colour, width: 1380 });

  // 1 ── hook
  {
    const n = `Good morning, everyone. Today we are going to learn about ${topic}. ${R(`open with a real-life situation from the students' own surroundings that makes them curious about ${topic}`)} Keep that picture in your mind, because by the end of this class you will be able to explain it yourself.`;
    segments.push({
      id: 'hook', kind: 'hook', title: `Why ${topic}?`, narration: n,
      commands: [
        cmdAt(n, null, { type: 'page.new', title: topic }),
        cmdAt(n, 'Today', heading('hook-title', topic)),
        cmdAt(n, '[Reviewer', line('hook-idea', R('one line or a picture for the opening situation'), 220, 'orange')),
        cmdAt(n, 'Keep that picture', { type: 'underline', target: 'hook-title', colour: 'orange' }),
      ],
    });
  }
  // 2 ── prior knowledge
  {
    const q = add(mcq('q-prior', `checks what students must already know before ${topic}`));
    const n = `Before we start, let us see what you remember. ${R(`name the earlier idea that ${topic} builds on`)} Look at the question on the board and choose your answer.`;
    segments.push({
      id: 'prior', kind: 'prior', title: 'What do we already know?', narration: n, question: q,
      commands: [cmdAt(n, null, line('prior-head', 'What do we already know?', 330, 'purple')), cmdAt(n, 'Look at the question', { type: 'poll.show', questionId: q, at: [200, 420] })],
    });
  }
  // 3–5 ── three teaching steps, each with two alternative explanations and Hindi / Telugu re-explanations
  const stepNames = [`The key idea of ${topic}`, `How ${topic} works`, `Using ${topic}`];
  const stepAsk = [`add the key idea of ${topic} here`, `explain how it works, one small step at a time`, `show how the idea is used, with one everyday example from India`];
  stepNames.forEach((name, i) => {
    const k = i + 1; const id = `step-${k}`;
    const n = `Step ${k}. ${name}. ${R(stepAsk[i])} Watch the board as I write this down, and tell me if any part is not clear.`;
    const a1 = `Let me explain it another way, with something you see every day. ${R(`an analogy for step ${k} of ${topic} using a familiar object or situation`)} Does this picture help?`;
    const a2 = `Here is one more way to see it, with a small example. ${R(`a short worked example or diagram for step ${k} of ${topic}`)} Follow each line on the board with me.`;
    segments.push({
      id, kind: 'step', title: name, narration: n, ...src,
      commands: [
        cmdAt(n, null, { type: 'page.new', title: `Step ${k}` }),
        cmdAt(n, name, heading(`${id}-head`, `${k}. ${name}`)),
        cmdAt(n, '[Reviewer', line(`${id}-idea`, R(`board line for step ${k}: the idea in a few words`), 200)),
        cmdAt(n, 'Watch the board', maths
          ? { type: 'math.write', id: `${id}-math`, latex: `\\text{${R(`formula or rule for step ${k}`).replace(/[\\{}]/g, '')}}`, at: [100, 340], size: 40 }
          : line(`${id}-detail`, R(`a supporting fact, label or example for step ${k}`), 340, 'green')),
        cmdAt(n, 'tell me', { type: 'highlight', target: `${id}-idea`, colour: 'orange' }),
      ],
      alt: [
        { style: 'analogy', narration: a1, commands: [cmdAt(a1, '[Reviewer', line(`${id}-alt1`, R(`analogy for step ${k} in a few words`), 500, 'purple')), cmdAt(a1, 'Does this', { type: 'circle', target: `${id}-idea`, colour: 'purple' })] },
        { style: 'example', narration: a2, commands: [cmdAt(a2, '[Reviewer', line(`${id}-alt2`, R(`example for step ${k}, line by line`), 500, 'green')), cmdAt(a2, 'Follow each line', { type: 'underline', target: `${id}-idea`, colour: 'green' })] },
      ],
      translations: {
        hi: `[समीक्षक: ${topic} के चरण ${k} की व्याख्या यहाँ सरल हिंदी में लिखें]`,
        te: `[సమీక్షకులు: ${topic} లోని ${k}వ దశ వివరణను ఇక్కడ సులభమైన తెలుగులో రాయండి]`,
      },
    });
    if (i === 1) {
      const q = add(mcq('q-check-1', `checks steps 1 and 2 of ${topic}, with a common mistake among the options`));
      const cn = `Quick check. Answer the question on the board on your own, and then we will look at it together.`;
      segments.push({ id: 'check-1', kind: 'check', title: 'Quick check', narration: cn, question: q, commands: [cmdAt(cn, null, { type: 'page.new', title: 'Quick check' }), cmdAt(cn, 'Answer', { type: 'poll.show', questionId: q, at: [200, 220] })] });
    }
  });
  // 6 ── worked example
  {
    const n = `Now let us work through one example together. ${R(`read out a worked example on ${topic} and solve it aloud, one line at a time`)} Notice how every line follows from the line before it.`;
    segments.push({
      id: 'worked', kind: 'worked', title: 'Worked example', narration: n, ...src,
      commands: [
        cmdAt(n, null, { type: 'page.new', title: 'Worked example' }),
        cmdAt(n, 'Now', heading('worked-head', 'Worked example')),
        cmdAt(n, '[Reviewer', line('worked-q', R('the example question'), 190)),
        cmdAt(n, '[Reviewer', line('worked-l1', R('line 1 of the solution'), 310)),
        cmdAt(n, 'Notice', line('worked-l2', R('line 2 of the solution'), 410)),
        cmdAt(n, 'Notice', line('worked-ans', R('the answer, with its unit'), 530, 'green')),
        cmdAt(n, 'follows', { type: 'circle', target: 'worked-ans', colour: 'green' }),
      ],
    });
  }
  // 7 ── you try
  {
    const q = add(maths ? stepsQ('q-you-try', `is like the worked example on ${topic}`) : short('q-you-try', `is like the worked example on ${topic}`, 2));
    const n = `Your turn. Try the question on the board in your notebook. Take your time, show your working, and raise your hand if you are stuck.`;
    segments.push({
      id: 'you-try', kind: 'you_try', title: 'You try', narration: n, question: q,
      commands: [cmdAt(n, null, { type: 'page.new', title: 'You try' }), cmdAt(n, 'Your turn', heading('try-head', 'You try')), cmdAt(n, 'Try the question', { type: 'poll.show', questionId: q, at: [200, 220] })],
    });
  }
  // 8 ── second check
  {
    const q = add(mcq('q-check-2', `checks whether students can use ${topic} in a new situation`));
    const n = `One more check before we finish. Read the question carefully and choose the best answer.`;
    segments.push({ id: 'check-2', kind: 'check', title: 'Check for understanding', narration: n, question: q, commands: [cmdAt(n, null, { type: 'clear' }), cmdAt(n, 'Read the question', { type: 'poll.show', questionId: q, at: [200, 220] })] });
  }
  // 9 ── recap
  const recapPoints = [R(`first thing to remember about ${topic}`), R(`second thing to remember about ${topic}`), R(`third thing to remember about ${topic}`)];
  {
    const n = `Let us go over what we learnt today about ${topic}. ${R('say the three recap points in simple words')} These points will also be in your notes after the class.`;
    segments.push({
      id: 'recap', kind: 'recap', title: 'What we learnt today', narration: n,
      commands: [cmdAt(n, null, { type: 'page.new', title: 'Recap' }), cmdAt(n, 'Let us', heading('recap-head', 'What we learnt today')), cmdAt(n, '[Reviewer', { type: 'recap.build', id: 'recap-list', points: recapPoints })],
    });
  }
  // 10–12 ── exit ticket
  const exitAbout = [`checks the key idea of ${topic} (easy)`, `checks how ${topic} works (medium)`, `asks students to use ${topic} in a new situation (harder)`];
  exitAbout.forEach((about, i) => {
    const k = i + 1;
    const q = add(i === 2 && !maths ? short(`q-exit-${k}`, about) : mcq(`q-exit-${k}`, about));
    const n = `Exit question ${k} of 3. Answer on your own — this tells me what to help you with next time.`;
    segments.push({
      id: `exit-${k}`, kind: 'exit', title: `Exit question ${k}`, narration: n, question: q,
      commands: [cmdAt(n, null, i === 0 ? { type: 'page.new', title: 'Exit ticket' } : { type: 'clear' }), cmdAt(n, 'Answer', { type: 'poll.show', questionId: q, at: [200, 200] })],
    });
  });

  // worksheets: three levels, four questions each
  const worksheetQuestions: Record<string, Question> = {};
  const ws = (q: Question) => { worksheetQuestions[q.id] = q; return q.id; };
  const worksheets = {
    support: [
      ws(mcq('ws-s1', `recalls the key idea of ${topic}`)), ws(mcq('ws-s2', `uses ${topic} in the simplest case`)),
      ws(short('ws-s3', `asks for one key word about ${topic}`)), ws(short('ws-s4', `is a simple one-step question on ${topic}`)),
    ],
    core: [
      ws(mcq('ws-c1', `applies ${topic} to a textbook-style problem`)), ws(short('ws-c2', `applies ${topic} to a textbook-style problem`, 2)),
      ws(maths ? stepsQ('ws-c3', `applies ${topic} in two steps`) : short('ws-c3', `connects two ideas from ${topic}`, 2)), ws(short('ws-c4', `uses ${topic} in an everyday Indian context`, 2)),
    ],
    stretch: [
      ws(mcq('ws-x1', `needs careful thinking about ${topic}`, 2)), ws(maths ? stepsQ('ws-x2', `is a multi-step word problem on ${topic}`, 4) : short('ws-x2', `asks "why" about ${topic}`, 2)),
      ws(short('ws-x3', `spots and corrects a common mistake in ${topic}`, 2)), ws(longQ('ws-x4', `asks students to explain ${topic} in their own words`)),
    ],
  };

  return {
    v: 1,
    title: chapter && chapter.toLowerCase() !== topic.toLowerCase() ? `${topic} — ${chapter}` : topic,
    board, grade, subject, language: 'en',
    skills: [{ id: skillId, name: topic, ...(p.nodeId ? { nodeId: p.nodeId } : {}) }],
    segments, questions, worksheets, worksheetQuestions,
    recap: { points: recapPoints },
    dinner: [`Ask your child: "What did you learn about ${topic} today?"`, R(`a simple question a parent can ask at dinner about ${topic}`), R(`something the child can show or point out at home that uses ${topic}`)],
  };
}

export { countPlaceholders };

// ───────────────────────── LLM path ─────────────────────────
export function lessonPrompt(p: LessonParams): { system: string; prompt: string } {
  const topic = clean(p.topic, 'the topic'); const subject = clean(p.subject, 'General'); const board = clean(p.board, 'CBSE');
  const system = [
    `You are an expert ${board} Class ${p.grade} ${subject} teacher in India who writes lessons for an AI co-teacher that teaches on a digital whiteboard while a human mentor is in the room.`,
    'You reply with ONE JSON object only — a LessonScript (v1). No markdown, no commentary, no code fences.',
    'Accuracy rule: use only facts that are in the NCERT / board textbook for this class. If you are not sure of a fact, write "[Reviewer: check …]" instead of guessing. A human reviewer checks every lesson before it is taught.',
    'Child safety: nothing violent, sexual, frightening, political or religiously divisive; no brand promotion; no links, phone numbers or names of real students.',
  ].join('\n');
  const schema = `LessonScript = {
  "v": 1, "title": string, "board": "${board}", "grade": ${p.grade}, "subject": "${subject}", "language": "en",
  "skills": [{ "id": string, "name": string${p.nodeId ? `, "nodeId": "${p.nodeId}"` : ''} }],
  "segments": Segment[],
  "questions": { [id]: Question },            // every question used by a segment
  "worksheets": { "support": id[], "core": id[], "stretch": id[] },   // at least 4 ids per level
  "worksheetQuestions": { [id]: Question },
  "recap": { "points": string[] },            // 3–5 short points
  "dinner": string[]                          // 2–3 "ask your child at dinner" prompts for parents
}
Segment = {
  "id": string (unique), "kind": "hook"|"prior"|"step"|"worked"|"you_try"|"check"|"recap"|"exit", "title": string,
  "narration": string,                        // what the teacher says, spoken English, short sentences (word counts are in the rules)
  "commands": [{ "at": wordIndex, "cmd": BoardCommand }],
  "alt": [{ "style": "analogy"|"diagram"|"example"|"story"|"local", "narration": string, "commands": [...] }],  // step only: exactly 2
  "translations": { "hi": string, "te": string },   // step only
  "question": questionId,                     // prior, you_try, check, exit
  "sources": [{ "type": "textbook"|"syllabus", "ref": string, "label": string }]
}
Question = {
  "id": string (same as its key), "type": "mcq"|"numeric"|"short"|"steps"|"long", "text": string, "marks": number,
  "options": string[4],                       // mcq only
  "answer": string,                           // mcq: exact text of the correct option; numeric: the number; short: accepted answer, "|" between alternatives; steps: final answer e.g. "x = 4"
  "rubric": [{ "step": string, "marks": number, "expect": string }],   // steps (required) and long: for steps, "expect" is the expected line, e.g. "2x = 8"
  "hint": string, "explain": string, "skill": skillId,
  "similar": Question                         // optional: a similar question for the fix-it loop
}`;
  const commands = `BoardCommand (the board is ${BOARD_W}×${BOARD_H} units; "at" inside a command is [x, y]). Allowed "type" values: ${BOARD_COMMAND_TYPES.join(', ')}.
Common forms:
  {"type":"page.new","title":string}
  {"type":"text.write","id":string,"content":string,"at":[x,y],"size":44,"colour":"ink"|"blue"|"red"|"green"|"orange"|"purple"|"grey"}
  {"type":"math.write","id":string,"latex":string,"at":[x,y]}  or  {"type":"math.write","id":string,"steps":[{"latex":string,"reason":string}],"at":[x,y]}
  {"type":"shape.draw","id":string,"shape":"line"|"polyline"|"polygon"|"rect"|"circle"|"ellipse"|"arc","points":[[x,y],...],"label":string,"colour":colour,"fill":"#fde68a","dashed":true}   // dashed lines suit heights, guides and folds
  {"type":"arrow","from":[x,y],"to":[x,y],"label":string}
  {"type":"highlight"|"circle"|"underline"|"erase","target":idOfSomethingDrawnEarlier}
  {"type":"numberline","id":string,"at":[x,y],"min":number,"max":number,"marks":[{"value":number,"label":string}],"jumps":[{"from":number,"to":number,"label":string}]}
  {"type":"table.draw","id":string,"at":[x,y],"rows":[[string]]}
  {"type":"graph.plot","id":string,"at":[x,y],"fns":[{"expr":"2*x+1"}],"axes":{"x":[-10,10],"y":[-10,10]}}
  {"type":"venn","id":string,"at":[x,y],"sets":[{"label":string,"items":[string]}],"both":[string]}
  {"type":"timeline","id":string,"at":[x,y],"events":[{"when":string,"label":string}]}
  {"type":"sim.start","id":string,"simId":"pendulum"|"projectile"|"fraction_pizza"|"place_value"|"reaction"|"number_balance","at":[x,y]}
  {"type":"poll.show","questionId":id,"at":[x,y]}
  {"type":"recap.build","points":[string]}
  {"type":"zoom","region":[x,y,w,h]|null}   {"type":"clear"}`;
  const rules = [
    'Teaching sequence (in this order): 1 hook → 1 prior (with a question) → 4 or 5 step segments, with a check (question) after the second step → 2 worked segments (the second is harder or uses a real-life context, and shows a common mistake being avoided) → 1 you_try (question) → 1 check (question) → 1 recap → exactly 3 exit segments (one question each: easy, medium, harder).',
    'Narration length: hook 60–90 words; prior 40–70; step 80–130; worked 110–170; you_try, check and exit 25–50; recap 60–90. The lesson must be a real class, not an outline — never write fewer words than these ranges (a step of 60 words is too short: add the spoken question, the pointing, the "remember this" line). Prior, you_try and check narrations introduce the question in your own words (set the scene, say what to look for) — never just "try this question".',
    'Teach like a good teacher at a whiteboard, not like a textbook: say what you are writing as you write it ("let me draw…", "now I mark the height with a dashed line"), ask the class a small question and answer it a few words later, point at things ("see this red line?"), name the common mistake before students make it, and end each step with one sentence that says what to remember.',
    'Board choreography — every hook, step and worked segment has at least 5 timed commands, and: (a) writes with text.write / math.write (use math.write with "steps" so lines appear one by one with a "reason"), (b) draws the diagram with shape.draw / arrow, giving dashed:true to helper lines, (c) uses colour on purpose (blue = given, red = the thing being asked or the mistake, green = result), and (d) uses at least one of highlight / circle / underline on something already drawn at the very word the teacher says it ("this base", "this height"). Put page.new only at the start of a segment, never in the middle, and at most one page.new per segment.',
    'The diagram must match the words: coordinates must really form the shape described (a right angle where you say perpendicular, equal sides where you say equal, the height dropped from the true apex to the true base), with labels (vertex letters and the given lengths) written next to it using text.write. Draw to scale (about 50 board units per cm) and keep the base horizontal so a perpendicular height is simply a vertical dashed line whose foot has the same x as the apex. Prefer the simple, textbook-standard numbers (for a right triangle use 3-4-5 or 6-8-10, not 5-12-13 with a foot you cannot place). Add a text.write for the finished answer in green and highlight or circle it when the teacher says it. Numbers in the writing must equal numbers in the narration.',
    'Every step has exactly 2 alternative explanations in "alt" that teach the SAME idea in a different way (an analogy, a diagram, a worked example, a story or a local context) — not a repeat of the main narration.',
    'Every step has "translations.hi" (Hindi, Devanagari script) and "translations.te" (Telugu script): the same step re-explained in simple spoken language, 50–90 words, keeping the numbers and technical terms (you may keep the English term in brackets). Board text stays in English.',
    `Indian context: use rupees (₹), Indian names (for example Asha, Ravi, Meena, Imran, Lakshmi), cricket, kirana shops, mangoes, rotis, auto-rickshaws, monsoon, festivals and places students in India know. Use the metric system and the Indian number system (lakh, crore) where numbers are large.`,
    '"at" on a timed command is the 0-based index of the narration WORD (split on spaces) at which the board acts; it must be between 0 and the number of words. Spread the commands through the narration so the board keeps pace with the voice — write as the teacher says it.',
    `Layout: keep everything inside ${BOARD_W}×${BOARD_H} with a margin of 60. Title at about [80, 60]; body lines from y = 180 downwards, about 90–110 apart; at most 6 lines of writing per page, then start a new page with page.new. Diagrams, graphs and number lines go on the right half or below the text and must not overlap writing. Give an "id" to anything you will highlight, circle, underline or erase later — and only target ids drawn earlier.`,
    'Narration is spoken: short sentences, one idea at a time, ask the class small questions, no symbols that cannot be read aloud (say "x squared", not "x^2").',
    'Questions: mcq answers must be the exact text of one option; wrong options should be real misconceptions. Numeric answers are plain numbers (a unit may follow). Every "steps" question has a rubric whose "expect" lines are the mathematical lines a correct solution contains, ending with the final answer.',
    'Worksheets: support (easier, scaffolded), core (textbook level), stretch (harder, multi-step) — at least 4 questions each, all defined in "worksheetQuestions".',
    'Every step and worked segment lists its "sources": the textbook chapter/section it comes from' + (p.nodeId ? ` and the syllabus point {"type":"syllabus","ref":"${p.nodeId}"}.` : '.'),
    'Length: the whole lesson should take 20–30 minutes at 150 words per minute plus 40 seconds per question. Keep every "alt" to 50–80 words (at least 40) with 3–5 commands, so the whole reply stays compact JSON (no indentation, no blank lines).',
    'Use a different Indian everyday context in the hook and in each worked example (for example a triangular sail, a flag, a slice of paratha, a roof gable, a farmer\'s triangular plot priced in ₹) — never the same one twice, and never a Western-only one.',
  ];
  const prompt = [
    `Write a complete lesson on "${topic}"${p.chapter ? ` (chapter: ${clean(p.chapter, '')})` : ''} for ${board} Class ${p.grade} ${subject}.`,
    '', 'Return JSON in exactly this shape:', schema, '', commands, '', 'Rules:', ...rules.map((r, i) => `${i + 1}. ${r}`), '', 'Return the JSON object only.',
  ].join('\n');
  return { system, prompt };
}

export class LessonParseError extends Error {
  errors: string[];
  constructor(message: string, errors: string[] = []) { super(message); this.name = 'LessonParseError'; this.errors = errors; }
}

/** Pulls the outermost JSON object out of a model reply (handles code fences and chatter before / after). */
export function extractJson(text: string): string | null {
  const s = String(text ?? '');
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/.exec(s);
  const body = fence && fence[1].includes('{') ? fence[1] : s;
  const start = body.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return body.slice(start, i + 1); }
  }
  return body.slice(start); // cut off: let the repair step try
}
/** Light repair of almost-JSON: trailing commas, comments, unclosed brackets at the end (never touches string contents). */
function repairJson(src: string): string {
  let out = ''; let inStr = false, esc = false; const stack: string[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      out += c === '\n' ? '\\n' : c === '\r' ? '' : c === '\t' ? '\\t' : c;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    if (c === '}' || c === ']') { out = out.replace(/,\s*$/, ''); stack.pop(); }
    out += c;
  }
  if (inStr) out += '"';
  out = out.replace(/[,:]\s*$/, (m) => (m.trim() === ':' ? ': null' : ''));
  while (stack.length) out += stack.pop();
  return out;
}

/**
 * Reads a model reply into a LessonScript: finds the JSON, repairs small slips, fills obvious defaults
 * (v, language, question ids from their keys, missing command lists, out-of-range word indexes), then validates.
 * Throws LessonParseError with readable `errors` when the result is not a valid lesson.
 */
export function parseLessonJson(text: string): LessonScript {
  const raw = extractJson(text);
  if (!raw) throw new LessonParseError('The reply did not contain a lesson (no JSON object was found).');
  let data: any;
  try { data = JSON.parse(raw); } catch {
    try { data = JSON.parse(repairJson(raw)); } catch (e) {
      throw new LessonParseError(`The lesson could not be read: the JSON is broken (${e instanceof Error ? e.message : 'syntax error'}).`);
    }
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && !data.segments) {
    const inner = data.lesson ?? data.script ?? data.LessonScript ?? data.lessonScript;
    if (inner && typeof inner === 'object' && inner.segments) data = inner;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new LessonParseError('The reply is not a lesson object.');

  if (data.v === undefined || data.v === '1') data.v = 1;
  if (data.language === undefined) data.language = 'en';
  if (typeof data.grade === 'string' && /^\s*(class\s*)?\d+\s*$/i.test(data.grade)) data.grade = Number(data.grade.replace(/\D/g, ''));
  if (data.board === undefined) data.board = 'CBSE';
  if (!Array.isArray(data.skills)) data.skills = [];
  if (Array.isArray(data.recap)) data.recap = { points: data.recap };
  const drawn = new Set<string>(); // ids drawn so far in the lesson (models often highlight something they never drew)
  const fixExplanation = (e: any, base?: Set<string>) => {
    if (!e || typeof e !== 'object') return;
    if (!Array.isArray(e.commands)) e.commands = [];
    const count = typeof e.narration === 'string' ? words(e.narration).length : 0;
    e.commands = e.commands.filter((c: any) => c && typeof c === 'object').map((c: any) => {
      if (c.cmd === undefined && typeof c.type === 'string') { const { at, ...cmd } = c; c = { at: typeof at === 'number' ? at : 0, cmd }; } // flattened form
      let at = typeof c.at === 'string' ? Number(c.at) : c.at;
      if (typeof at !== 'number' || !Number.isFinite(at)) at = 0;
      at = Math.max(0, Math.min(count, Math.round(at)));
      return { ...c, at };
    });
    // drop highlight / circle / underline / erase commands whose target was never drawn earlier (a harmless slip, not a reason to reject the lesson)
    const seen = new Set<string>(base ?? drawn);
    e.commands = e.commands.map((c: any, i: number) => ({ c, i })).sort((x: any, y: any) => x.c.at - y.c.at || x.i - y.i).map((x: any) => x.c).filter((c: any) => {
      const cmd = c.cmd;
      if (cmd && ['highlight', 'circle', 'underline', 'erase'].includes(cmd.type) && typeof cmd.target === 'string' && !seen.has(cmd.target)) return false;
      if (cmd && typeof cmd.id === 'string') seen.add(cmd.id);
      return true;
    });
    if (!base) for (const id of seen) drawn.add(id);
  };
  if (Array.isArray(data.segments)) {
    for (const seg of data.segments) {
      if (!seg || typeof seg !== 'object') continue;
      fixExplanation(seg);
      if (typeof seg.title !== 'string') seg.title = typeof seg.id === 'string' ? seg.id : '';
      if (Array.isArray(seg.alt)) { const before = new Set(drawn); seg.alt.forEach((x: any) => fixExplanation(x, before)); } else if (seg.alt !== undefined) delete seg.alt;
      if (seg.question === null || seg.question === '') delete seg.question;
      for (const k of ['translations', 'sources']) if (seg[k] === null) delete seg[k];
    }
  }
  const fixQuestions = (qs: any) => {
    if (Array.isArray(qs)) qs = Object.fromEntries(qs.filter((q) => q && typeof q === 'object' && typeof q.id === 'string').map((q) => [q.id, q]));
    if (!qs || typeof qs !== 'object') return qs;
    for (const [key, q] of Object.entries<any>(qs)) {
      if (!q || typeof q !== 'object') continue;
      if (q.id === undefined) q.id = key;
      if (typeof q.answer === 'number') q.answer = String(q.answer);
      if (typeof q.marks !== 'number') q.marks = Number(q.marks) > 0 ? Number(q.marks) : 1;
      if (q.type === 'mcq' && Array.isArray(q.options) && typeof q.answer === 'string' && !q.options.includes(q.answer)) {
        const m = /^\(?([a-d])\)?[.)]?$/i.exec(q.answer.trim()); // "B" → the option text
        if (m && q.options[m[1].toLowerCase().charCodeAt(0) - 97] !== undefined) q.answer = q.options[m[1].toLowerCase().charCodeAt(0) - 97];
        else { const hit = q.options.find((o: unknown) => typeof o === 'string' && o.trim().toLowerCase() === q.answer.trim().toLowerCase()); if (hit) q.answer = hit; }
      }
      for (const k of ['options', 'rubric', 'hint', 'explain', 'skill', 'similar', 'answer']) if (q[k] === null) delete q[k];
    }
    return qs;
  };
  data.questions = fixQuestions(data.questions ?? {});
  if (data.worksheetQuestions !== undefined) data.worksheetQuestions = fixQuestions(data.worksheetQuestions);
  for (const k of ['worksheets', 'worksheetQuestions', 'dinner']) if (data[k] === null) delete data[k];

  const checks = validateScript(data);
  if (!checks.ok) {
    const shown = checks.errors.slice(0, 12);
    throw new LessonParseError(`The lesson draft has ${checks.errors.length} problem${checks.errors.length === 1 ? '' : 's'}:\n- ${shown.join('\n- ')}${checks.errors.length > shown.length ? `\n- … and ${checks.errors.length - shown.length} more` : ''}`, checks.errors);
  }
  return data as LessonScript;
}
