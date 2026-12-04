import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { words, type BoardCommandInput, type LessonScript, type SpeakOptions, type TTSProvider } from '../shared/types';
import { BoardEngine, type BoardState } from './engine';
import { LessonPlayer, SEGMENT_BEAT_MS, clockTTS, replayDurationMs, speechDurationMs, wordDurationMs, type PlayerState } from './player';

const LESSON: LessonScript = {
  v: 1, title: 'Equivalent fractions', board: 'CBSE', grade: 5, subject: 'Maths', language: 'en', skills: [{ id: 'eq', name: 'Equivalent fractions' }],
  recap: { points: ['Same value, different names'] },
  questions: { q1: { id: 'q1', type: 'mcq', text: 'Which fraction equals one half?', options: ['2/4', '1/3', '3/4'], answer: '2/4', marks: 1 } },
  segments: [
    {
      id: 'hook', kind: 'hook', title: 'Half a roti',
      narration: 'Today we share one roti between two friends. Each friend gets one half of the roti.',
      commands: [
        { at: 0, cmd: { type: 'text.write', id: 'title', content: 'Equivalent fractions', at: [80, 40], size: 64, colour: 'blue' } },
        { at: 3, cmd: { type: 'shape.draw', id: 'roti', shape: 'circle', points: [[400, 400], [400, 250]], fill: 'orange' } },
        { at: 3, cmd: { type: 'shape.draw', id: 'cut', shape: 'line', points: [[400, 250], [400, 550]] } },
        { at: 12, cmd: { type: 'math.write', id: 'half', latex: '\\frac{1}{2}', at: [640, 360], size: 64 } },
        { at: 99, cmd: { type: 'underline', target: 'title' } },
      ],
    },
    {
      id: 'step1', kind: 'step', title: 'Two quarters',
      narration: 'Now cut each half again. Two quarters cover the same roti as one half.',
      commands: [
        { at: 1, cmd: { type: 'shape.draw', id: 'cut2', shape: 'line', points: [[250, 400], [550, 400]], dashed: true } },
        { at: 5, cmd: { type: 'math.write', id: 'eq', latex: '\\frac{1}{2} = \\frac{2}{4}', at: [640, 520], size: 64 } },
        { at: 8, cmd: { type: 'highlight', target: 'eq', colour: 'orange' } },
        { at: 11, cmd: { type: 'numberline', id: 'line', at: [760, 760], width: 700, min: 0, max: 1, step: 0.25, marks: [{ value: 0.5, label: '1/2 = 2/4' }] } },
      ],
      alt: [
        { style: 'diagram', narration: 'Look at this fraction wall. One half is as long as two quarters.', commands: [{ at: 2, cmd: { type: 'diagram.insert', id: 'wall', libraryId: 'fraction_bar', at: [200, 160], size: [900, 600] } }, { at: 7, cmd: { type: 'circle', target: 'wall' } }] },
        { style: 'local', narration: 'Think of a ten rupee note and two five rupee coins.', commands: [{ at: 0, cmd: { type: 'text.write', id: 'money', content: '₹10 = ₹5 + ₹5', at: [200, 200], size: 72 } }] },
      ],
      translations: { hi: 'अब हर आधे को फिर से काटो। दो चौथाई उतनी ही रोटी है जितनी एक आधी।', te: 'ఇప్పుడు ప్రతి సగాన్ని మళ్ళీ కోయండి.' },
    },
    {
      id: 'check', kind: 'check', title: 'Quick check', question: 'q1',
      narration: 'Your turn. Which fraction is equal to one half?',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Quick check' } }, { at: 2, cmd: { type: 'poll.show', id: 'poll', questionId: 'q1' } }],
    },
    {
      id: 'recap', kind: 'recap', title: 'Recap',
      narration: 'Well done. Let us recap what we learnt today.',
      commands: [{ at: 4, cmd: { type: 'recap.build', id: 'recap', points: ['1/2 = 2/4', 'Same amount, different names'] } }],
    },
  ],
};

const shape = (s: BoardState) => ({ page: s.page, zoom: s.zoom, pages: s.pages.map((p) => ({ title: p.title, elements: p.elements.map((e) => ({ id: e.id, type: e.cmd.type, decorations: e.decorations.map((d) => d.kind) })) })) });

/** clockTTS that also notes when each word was spoken. */
function recordingTTS(log: { text: string; lang: string; rate?: number; word: number; t: number }[], speaks: { text: string; lang: string; rate?: number }[] = []): TTSProvider {
  const inner = clockTTS(150);
  return {
    name: 'recording',
    speak(text: string, opts: SpeakOptions) {
      speaks.push({ text, lang: opts.lang, rate: opts.rate });
      return inner.speak(text, { ...opts, onWord: (i) => { log.push({ text, lang: opts.lang, rate: opts.rate, word: i, t: Date.now() }); opts.onWord?.(i); } });
    },
  };
}

async function runUntil(cond: () => boolean, maxMs = 120000): Promise<void> {
  for (let t = 0; t < maxMs && !cond(); t += 20) await vi.advanceTimersByTimeAsync(20);
  expect(cond()).toBe(true);
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('clockTTS', () => {
  it('fires every word in order, longer words taking longer, and resolves done', async () => {
    const seen: [number, number][] = [];
    const start = Date.now();
    const h = clockTTS(150).speak('I photosynthesise today, friends.', { lang: 'en', onWord: (i) => seen.push([i, Date.now() - start]) });
    let done = false; void h.done.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(10000);
    expect(seen.map((s) => s[0])).toEqual([0, 1, 2, 3]);
    expect(seen[0][1]).toBe(0);
    expect(seen[2][1] - seen[1][1]).toBeGreaterThan(seen[1][1] - seen[0][1]);
    expect(done).toBe(true);
  });

  it('scales with rate and wpm', () => {
    expect(wordDurationMs('fraction', 150, 2)).toBeCloseTo(wordDurationMs('fraction', 150, 1) / 2, 6);
    expect(wordDurationMs('fraction', 300)).toBeCloseTo(wordDurationMs('fraction', 150) / 2, 6);
    expect(speechDurationMs('one two three four five six', 150)).toBeGreaterThan(1500);
    expect(speechDurationMs('one two three four five six', 150)).toBeLessThan(3500);
  });

  it('pauses, resumes and cancels', async () => {
    const seen: number[] = [];
    const h = clockTTS(150).speak('one two three four five six seven eight', { lang: 'en', onWord: (i) => seen.push(i) });
    let done = false; void h.done.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(700);
    const atPause = seen.length;
    expect(atPause).toBeGreaterThan(1);
    h.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen.length).toBe(atPause);
    h.resume();
    await vi.advanceTimersByTimeAsync(600);
    expect(seen.length).toBeGreaterThan(atPause);
    h.cancel();
    const atCancel = seen.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen.length).toBe(atCancel);
    expect(done).toBe(true);
  });

  it('finishes at once for empty text', async () => {
    let done = false;
    void clockTTS().speak('   ', { lang: 'en' }).done.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});

describe('LessonPlayer', () => {
  it('writes each command on the board within 150 ms of its word, and waits at the question', async () => {
    const wordLog: { text: string; lang: string; rate?: number; word: number; t: number }[] = [];
    const engine = new BoardEngine();
    const applied: { cmd: BoardCommandInput; t: number; instant: boolean }[] = [];
    const apply = engine.apply.bind(engine);
    engine.apply = (cmd, opts) => { applied.push({ cmd, t: Date.now(), instant: !!opts?.instant }); apply(cmd, opts); };
    const player = new LessonPlayer(LESSON, { tts: recordingTTS(wordLog), engine });
    const ends: { id: string; t: number }[] = [], starts: string[] = [], questions: string[] = [], mouths: number[] = [];
    let finished = 0;
    player.on('segment-start', (seg) => starts.push(seg.id));
    player.on('segment-end', (seg) => ends.push({ id: seg.id, t: Date.now() }));
    player.on('question', (q) => questions.push(q.questionId));
    player.on('mouth', (m) => mouths.push(m));
    player.on('finished', () => { finished++; });
    const states: PlayerState[] = [];
    player.on('state', (s) => states.push(s));

    const t0 = Date.now();
    player.play();
    expect(player.state.playing).toBe(true);
    await runUntil(() => player.state.waiting);

    // The question step: the player waits (no auto-advance) until continue().
    expect(player.state).toMatchObject({ seg: 2, segId: 'check', waiting: true, playing: false, finished: false });
    expect(questions).toEqual(['q1']);
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.state).toMatchObject({ seg: 2, waiting: true });
    expect(starts).toEqual(['hook', 'step1', 'check']);
    player.play(); // play() does not skip a question
    expect(player.state.waiting).toBe(true);
    const waited = 30000;

    player.continue();
    expect(player.state).toMatchObject({ seg: 3, waiting: false, playing: true });
    await runUntil(() => player.state.finished);
    expect(finished).toBe(1);
    expect(starts).toEqual(['hook', 'step1', 'check', 'recap']);
    expect(ends.map((e) => e.id)).toEqual(['hook', 'step1', 'check', 'recap']);
    expect(player.state).toMatchObject({ playing: false, waiting: false, finished: true });

    // Sync: every timed command reached the engine < 150 ms after its word was spoken.
    let checked = 0;
    for (const seg of LESSON.segments) {
      const count = words(seg.narration).length;
      for (const c of seg.commands) {
        const hit = applied.find((a) => a.cmd === c.cmd && !a.instant);
        expect(hit, `${seg.id} @${c.at} was applied`).toBeTruthy();
        if (c.at < count) {
          const spoken = wordLog.find((w) => w.text === seg.narration && w.word === c.at)!;
          expect(hit!.t - spoken.t).toBeGreaterThanOrEqual(0);
          expect(hit!.t - spoken.t).toBeLessThan(150);
        } else {
          // pinned beyond the last word → appears as the sentence ends
          expect(hit!.t).toBe(ends.find((e) => e.id === seg.id)!.t);
        }
        checked++;
      }
    }
    expect(checked).toBe(12);
    expect(engine.find('title')!.decorations.map((d) => d.kind)).toEqual(['underline']);

    // Words are reported in order; mouth values stay within 0…1 and close at the end.
    expect(wordLog.filter((w) => w.text === LESSON.segments[0].narration).map((w) => w.word)).toEqual(words(LESSON.segments[0].narration).map((_, i) => i));
    expect(mouths.length).toBeGreaterThan(20);
    expect(mouths.every((m) => m >= 0 && m <= 1)).toBe(true);
    expect(mouths.some((m) => m > 0.4)).toBe(true);
    expect(mouths[mouths.length - 1]).toBe(0);
    expect(states.every((s, i) => i === 0 || s !== states[i - 1])).toBe(true);

    // The estimate matches the clock.
    const took = Date.now() - t0 - waited;
    expect(Math.abs(took - replayDurationMs(LESSON))).toBeLessThan(600);

    // syncTo on a fresh player rebuilds exactly the played-through board.
    const mirror = new LessonPlayer(LESSON, { tts: clockTTS() });
    mirror.syncTo({ seg: 3 });
    expect(shape(mirror.engine.getState())).toEqual(shape(engine.getState()));
    expect(mirror.state).toMatchObject({ seg: 3, segId: 'recap', playing: false, waiting: false });
    player.dispose(); mirror.dispose();
  });

  it('syncTo equals the live board at any word', async () => {
    const snaps: { seg: number; word: number; shape: unknown }[] = [];
    const inner = clockTTS();
    let player!: LessonPlayer;
    const tts: TTSProvider = { name: 'snap', speak: (text, opts) => inner.speak(text, { ...opts, onWord: (i) => { opts.onWord?.(i); snaps.push({ seg: player.state.seg, word: i, shape: shape(player.engine.getState()) }); } }) };
    player = new LessonPlayer(LESSON, { tts });
    player.on('question', () => player.continue());
    player.play();
    await runUntil(() => player.state.finished);
    expect(snaps.length).toBeGreaterThan(40);
    const mirror = new LessonPlayer(LESSON, { tts: clockTTS() });
    for (const s of snaps) {
      mirror.syncTo({ seg: s.seg, variant: 'main', word: s.word });
      expect(shape(mirror.engine.getState()), `seg ${s.seg} word ${s.word}`).toEqual(s.shape);
      expect(mirror.engine.getState().pages.every((p) => p.elements.every((e) => e.bornAt === 0))).toBe(true);
    }
    // going backwards is deterministic too
    mirror.syncTo({ seg: 0, word: -1 });
    expect(mirror.engine.getState().pages).toEqual([{ elements: [] }]);
    mirror.syncTo({ seg: 0, word: 3 });
    expect(mirror.engine.getState().pages[0].elements.map((e) => e.id)).toEqual(['title', 'roti', 'cut']);
    expect(() => mirror.syncTo({ seg: 9 })).toThrow();
    const broken: LessonScript = { ...LESSON, segments: [{ ...LESSON.segments[0], commands: [{ at: 0, cmd: { type: 'text.write', content: 'no position' } as unknown as BoardCommandInput }] }] };
    expect(() => new LessonPlayer(broken, { tts: clockTTS() }).syncTo({ seg: 0 })).toThrow();
  });

  it('pauses and resumes mid-sentence', async () => {
    const player = new LessonPlayer(LESSON, { tts: clockTTS() });
    player.play();
    await vi.advanceTimersByTimeAsync(1500);
    const word = player.state.word;
    expect(word).toBeGreaterThan(1);
    player.pause();
    expect(player.state.playing).toBe(false);
    await vi.advanceTimersByTimeAsync(20000);
    expect(player.state).toMatchObject({ seg: 0, word, playing: false });
    player.play();
    await vi.advanceTimersByTimeAsync(1000);
    expect(player.state.word).toBeGreaterThan(word);
    expect(player.state.seg).toBe(0);
    // pausing in the beat between steps holds the next step until play()
    await runUntil(() => player.state.word === words(LESSON.segments[0].narration).length);
    player.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(player.state.seg).toBe(0);
    player.play();
    expect(player.state).toMatchObject({ seg: 1, playing: true });
    player.dispose();
  });

  it('a listener can stop the lesson at the end of a step', async () => {
    const player = new LessonPlayer(LESSON, { tts: clockTTS() });
    player.on('segment-end', () => player.pause());
    player.play();
    await vi.advanceTimersByTimeAsync(60000);
    expect(player.state).toMatchObject({ seg: 0, playing: false, word: words(LESSON.segments[0].narration).length });
    player.dispose();
  });

  it('simpler() goes main → alt0 → alt1 → main slower, drawing alternatives on a fresh page', async () => {
    const speaks: { text: string; lang: string; rate?: number }[] = [];
    const player = new LessonPlayer(LESSON, { tts: recordingTTS([], speaks) });
    player.goto(1);
    expect(player.state).toMatchObject({ seg: 1, variant: 'main', playing: false, word: -1 });
    expect(player.engine.getState().pages[0].elements.map((e) => e.id)).toEqual(['title', 'roti', 'cut', 'half']); // step 0 done, step 1 not begun
    player.simpler();
    expect(player.state.variant).toBe('alt0');
    const s = player.engine.getState();
    expect(s.pages).toHaveLength(2);
    expect(s.page).toBe(1);
    expect(s.pages[1]).toMatchObject({ title: 'Two quarters', elements: [] });
    expect(s.pages[0].elements.map((e) => e.id)).toContain('line'); // the first explanation stays on its page
    player.play();
    await runUntil(() => player.state.word >= 7);
    expect(speaks[speaks.length - 1]).toMatchObject({ text: LESSON.segments[1].alt![0].narration, lang: 'en', rate: 1 });
    expect(player.engine.getState().pages[1].elements.map((e) => [e.id, e.decorations.length])).toEqual([['wall', 1]]);
    player.simpler(); // keeps playing
    expect(player.state).toMatchObject({ variant: 'alt1', playing: true });
    await vi.advanceTimersByTimeAsync(50);
    expect(player.engine.find('money')).toBeTruthy();
    player.simpler();
    expect(player.state).toMatchObject({ variant: 'main', pace: 0.8 });
    await vi.advanceTimersByTimeAsync(50);
    expect(speaks[speaks.length - 1]).toMatchObject({ text: LESSON.segments[1].narration, rate: 0.8 });
    // after an alternative, the next step starts from the main board
    player.goto(1, 'alt1');
    await runUntil(() => player.state.seg === 2 && player.state.word >= 0);
    expect(shape(player.engine.getState()).pages.map((p) => p.title)).toEqual([undefined, 'Quick check']);
    player.dispose();
  });

  it('explainIn speaks the translation and replays the same drawing spread over its words', async () => {
    const speaks: { text: string; lang: string; rate?: number }[] = [];
    const log: { text: string; lang: string; rate?: number; word: number; t: number }[] = [];
    const player = new LessonPlayer(LESSON, { tts: recordingTTS(log, speaks), pace: 1.2 });
    player.goto(1);
    player.explainIn('hi');
    expect(player.state.variant).toBe('hi');
    player.play();
    const hi = LESSON.segments[1].translations!.hi!;
    await runUntil(() => player.state.word === words(hi).length);
    expect(speaks[speaks.length - 1]).toEqual({ text: hi, lang: 'hi', rate: 1.2 });
    const main = new LessonPlayer(LESSON, { tts: clockTTS() });
    main.syncTo({ seg: 1 });
    expect(shape(player.engine.getState())).toEqual(shape(main.engine.getState()));
    // spread evenly: 4 commands over 16 words → words 0, 4, 8, 12
    const mirror = new LessonPlayer(LESSON, { tts: clockTTS() });
    const idsAt = (word: number) => { mirror.syncTo({ seg: 1, variant: 'hi', word }); return mirror.engine.getState().pages[0].elements.map((e) => e.id).slice(4); };
    expect(words(hi)).toHaveLength(16);
    expect(idsAt(-1)).toEqual([]);
    expect(idsAt(0)).toEqual(['cut2']);
    expect(idsAt(3)).toEqual(['cut2']);
    expect(idsAt(4)).toEqual(['cut2', 'eq']);
    expect(idsAt(11)).toEqual(['cut2', 'eq']);
    expect(idsAt(12)).toEqual(['cut2', 'eq', 'line']);
    player.explainIn('en');
    expect(player.state.variant).toBe('main');
    // a language the step has no translation for falls back to the main explanation
    player.goto(0, 'te');
    expect(player.state.variant).toBe('main');
    player.dispose();
  });

  it('navigates with next / back / repeat, clamps pace and survives a bad command', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const script: LessonScript = { ...LESSON, segments: [{ ...LESSON.segments[0], commands: [{ at: 0, cmd: { type: 'bogus' } as unknown as BoardCommandInput }, ...LESSON.segments[0].commands] }, ...LESSON.segments.slice(1)] };
    const player = new LessonPlayer(script, { tts: clockTTS(), pace: 5 });
    expect(player.state.pace).toBe(1.4);
    player.setPace(0.1);
    expect(player.state.pace).toBe(0.6);
    player.setPace(1);
    player.play();
    await vi.advanceTimersByTimeAsync(400);
    expect(warn).toHaveBeenCalled();
    expect(player.engine.find('title')).toBeTruthy(); // the lesson went on
    player.next();
    expect(player.state).toMatchObject({ seg: 1, playing: true, word: -1 });
    await vi.advanceTimersByTimeAsync(1200);
    player.repeat();
    expect(player.state).toMatchObject({ seg: 1, word: -1 });
    expect(player.engine.find('cut2')).toBeUndefined();
    player.back();
    expect(player.state.seg).toBe(0);
    player.back();
    expect(player.state.seg).toBe(0);
    player.goto(99);
    expect(player.state.seg).toBe(3);
    let finished = 0; player.on('finished', () => { finished++; });
    player.next();
    expect(player.state.finished).toBe(true);
    expect(finished).toBe(1);
    player.goto(0); // a finished lesson can be started again
    expect(player.state).toMatchObject({ seg: 0, finished: false });
    player.dispose();
    warn.mockRestore();
    expect(SEGMENT_BEAT_MS).toBeGreaterThan(0);
  });
});
