import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Beat, Blueprint, LayoutState, NextBeatRequest, NextBeatResponse, TeacherPersona } from '../shared/teaching/types';
import type { Segment, SpeakOptions, TTSProvider } from '../shared/types';
import { clockTTS } from '../board/player';
import { BeatRunner, FETCH_BUDGET_MS, guardedTTS, normalizeBeat, recapBeat, templateBeat, type RunnerApi, type RunnerOptions } from './beatRunner';

const persona: TeacherPersona = { name: "Meera Ma'am", languages: ['en', 'hi', 'te'], style: 'warm', paceWpm: 130, honorific: "Ma'am" };
const SAY = 'This is one short sentence for the class to hear today.';

function beat(id: string, extra: Partial<Beat> = {}): Beat {
  return { id, move: 'explain', narration: `${SAY} ${id}.`, ops: [{ at: 0, op: { op: 'line', text: `line ${id}` } }], ...extra };
}
function blueprint(n: number, opts: { prebuilt?: boolean; moves?: Record<number, Beat['move']> } = {}): Blueprint {
  return {
    v: 2, topic: 'Fractions', grade: 7, subject: 'Maths', board: 'CBSE', durationMin: 40, goals: ['Add fractions'], prerequisites: [], misconceptions: [], examples: [],
    analogies: [], checks: {}, recap: ['Same denominator first'], tier: 'A',
    seeds: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, move: opts.moves?.[i] ?? 'explain', goal: `goal ${i}`, ...(opts.prebuilt ? { beat: beat(`seed${i}`, { translations: { hi: `हिन्दी ${i} एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह।` } }) } : {}) })),
  };
}
/** Fake layout engine: one text command per beat, pinned to word 0; `translations` kept. */
function toSegment(b: Beat, state: LayoutState): { segment: Segment; state: LayoutState } {
  return {
    segment: { id: b.id, kind: 'step', title: b.move, narration: b.narration, translations: b.translations, commands: [{ at: 0, cmd: { type: 'text.write', id: `t-${b.id}`, content: b.narration.slice(0, 20), at: [100, 100 + state.cursorY], size: 40 } }] },
    state: { ...state, cursorY: state.cursorY + 60 },
  };
}
const response = (b: Beat, extra: Partial<NextBeatResponse> = {}): NextBeatResponse => ({ beat: b, provider: 'fake', cost_inr: 0.1, ms: 5, fallback: false, seedAdvance: 0, ...extra });

interface Spoken { text: string; lang: string; rate?: number }
function recordingTTS(spoken: Spoken[], wpm = 6000): TTSProvider {
  const inner = clockTTS(wpm);
  return { name: 'rec', speak(text: string, opts: SpeakOptions) { spoken.push({ text, lang: opts.lang, rate: opts.rate }); return inner.speak(text, opts); } };
}
function setup(api: RunnerApi, over: Partial<RunnerOptions> & { n?: number; prebuilt?: boolean; wpm?: number } = {}) {
  const spoken: Spoken[] = [];
  const bp = over.blueprint ?? blueprint(over.n ?? 4, { prebuilt: over.prebuilt });
  const runner = new BeatRunner({ blueprint: bp, orgId: 'org', sectionId: 'sec', persona, api, tts: recordingTTS(spoken, over.wpm), beatToSegment: toSegment, newLayoutState: () => ({ page: 0, used: [], cursorY: 0, split: false }), online: () => true, ...over });
  const events: string[] = [];
  runner.on('beat-start', (b) => events.push(`start:${b.beat.id}`));
  runner.on('beat-end', (b) => events.push(`end:${b.beat.id}`));
  return { runner, spoken, events, bp };
}
/** An api whose nextBeat answers with beat `ai<seedIndex>` after `delay` ms. */
function fakeApi(opts: { delay?: number; advance?: (req: NextBeatRequest) => number; make?: (req: NextBeatRequest) => Beat } = {}) {
  const reqs: NextBeatRequest[] = [];
  const nextBeat = vi.fn(async (req: NextBeatRequest) => {
    reqs.push(structuredClone(req));
    if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
    return response(opts.make?.(req) ?? beat(`ai${req.seedIndex}`), { seedAdvance: opts.advance?.(req) ?? 0 });
  });
  const api: RunnerApi = { nextBeat };
  return { api, reqs, nextBeat };
}
async function runUntil(cond: () => boolean, maxMs = 120000): Promise<void> {
  for (let t = 0; t < maxMs && !cond(); t += 25) await vi.advanceTimersByTimeAsync(25);
  expect(cond()).toBe(true);
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('BeatRunner: playing beats', () => {
  it('fetches the first beat, draws it on the board and speaks it', async () => {
    const { api, reqs } = fakeApi();
    const { runner, spoken, events } = setup(api);
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    expect(events[0]).toBe('start:ai0');
    expect(spoken[0].text).toContain('ai0');
    expect(runner.engine.find('t-ai0')).toBeTruthy();
    expect(reqs[0]).toMatchObject({ org_id: 'org', section_id: 'sec', seedIndex: 0, lang: 'en', persona, wantCallOn: true });
    expect(reqs[0].blueprint?.topic).toBe('Fractions');
    runner.dispose();
  });

  it('plays every seed in order, keeps the board between beats and finishes', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 3 });
    const fin = vi.fn(); runner.on('finished', fin);
    await runner.start();
    await runUntil(() => fin.mock.calls.length > 0);
    expect(events.filter((e) => e.startsWith('start:'))).toEqual(['start:ai0', 'start:ai1', 'start:ai2']);
    expect(runner.engine.find('t-ai0') && runner.engine.find('t-ai1') && runner.engine.find('t-ai2')).toBeTruthy();   // nothing was wiped between beats
    expect(runner.getState().status).toBe('finished');
    expect(runner.history.map((h) => h.id)).toEqual(['ai0', 'ai1', 'ai2']);
    runner.dispose();
  });

  it('sends blueprint_id instead of the whole blueprint when it knows the id', async () => {
    const { api, reqs } = fakeApi();
    const { runner } = setup(api, { blueprintId: 'bp-1' });
    await runner.start();
    expect(reqs[0].blueprint_id).toBe('bp-1');
    expect(reqs[0].blueprint).toBeUndefined();
    runner.dispose();
  });

  it('adds the cost of the beats to the state', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 2 });
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    expect(runner.getState().cost_inr).toBeGreaterThan(0.15);
    runner.dispose();
  });
});

describe('BeatRunner: prefetch', () => {
  it('prepares the next two beats while the first one plays', async () => {
    const { api, reqs } = fakeApi();
    const { runner, events } = setup(api, { n: 6 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    await vi.advanceTimersByTimeAsync(5);
    expect(reqs.map((r) => r.seedIndex)).toEqual([0, 1, 2]);            // beat 0 playing, beats 1 and 2 already requested
    expect(runner.getState().ready).toBe(2);
    await runUntil(() => events.includes('start:ai1'));
    await vi.advanceTimersByTimeAsync(5);
    expect(reqs.map((r) => r.seedIndex)).toEqual([0, 1, 2, 3]);         // and it keeps two ahead
    runner.dispose();
  });

  it('sends the history of the beats before it (including prepared ones)', async () => {
    const { api, reqs } = fakeApi();
    const { runner, events } = setup(api, { n: 5 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    await vi.advanceTimersByTimeAsync(5);
    expect(reqs[0].history).toEqual([]);
    expect(reqs[2].history.map((h) => h.id)).toEqual(['ai0', 'ai1']);
    runner.dispose();
  });

  it('warms the voice cache for beats that are waiting their turn', async () => {
    const { api } = fakeApi();
    const warm = vi.fn();
    const { runner } = setup(api, { n: 4, prefetchSpeech: warm });
    await runner.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(warm.mock.calls.map((c) => c[0]).some((t: string) => t.includes('ai1'))).toBe(true);
    runner.dispose();
  });
});

describe('BeatRunner: fetch budget and fallbacks', () => {
  it('uses the blueprint beat when the first beat takes longer than 6 s', async () => {
    const { api } = fakeApi({ delay: 60_000 });
    const { runner, events } = setup(api, { prebuilt: true });
    const fb = vi.fn(); runner.on('fallback', fb);
    const p = runner.start();
    await vi.advanceTimersByTimeAsync(FETCH_BUDGET_MS - 100);
    expect(events).toEqual([]);
    expect(runner.getState().status).toBe('thinking');
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(events[0]).toBe('start:seed0');
    expect(fb).toHaveBeenCalledWith(expect.objectContaining({ reason: 'timeout', source: 'seed' }));
    expect(runner.getState().fallbacks).toBeGreaterThanOrEqual(1);
    runner.dispose();
  });

  it('falls back to the "let us think" beat when the seed has no pre-built beat', async () => {
    const { api } = fakeApi({ delay: 60_000 });
    const { runner, events } = setup(api, { prebuilt: false });
    void runner.start();
    await vi.advanceTimersByTimeAsync(FETCH_BUDGET_MS + 200);
    expect(events[0]).toMatch(/^start:tpl-/);
    expect(runner.currentBeat?.narration).toMatch(/think about this together/);
    expect(runner.getState().lastSource).toBe('template');
    runner.dispose();
  });

  it('ignores the late answer of a request that timed out', async () => {
    const { api, reqs } = fakeApi({ delay: 9_000 });
    const { runner, events } = setup(api, { prebuilt: true, n: 4 });
    void runner.start();
    await vi.advanceTimersByTimeAsync(FETCH_BUDGET_MS + 500);
    expect(events[0]).toBe('start:seed0');
    await vi.advanceTimersByTimeAsync(5_000);          // the AI beat for seed 0 arrives now: it must not replay seed 0
    expect(events.filter((e) => e === 'start:ai0')).toEqual([]);
    expect(reqs[0].seedIndex).toBe(0);
    runner.dispose();
  });

  it('a failing api never stops the lesson (seed beats, then templates)', async () => {
    const nextBeat = vi.fn(async () => { throw new Error('502'); });
    const { runner, events } = setup({ nextBeat }, { prebuilt: true, n: 3 });
    const fin = vi.fn(); runner.on('finished', fin);
    await runner.start();
    await runUntil(() => fin.mock.calls.length > 0);
    expect(events.filter((e) => e.startsWith('start:'))).toEqual(['start:seed0', 'start:seed1', 'start:seed2']);
    runner.dispose();
  });

  it('does not repeat the safe beat for ever: after two it moves to the next seed', async () => {
    const nextBeat = vi.fn(async () => { throw new Error('down'); });
    const { runner, events } = setup({ nextBeat }, { n: 2 });
    const fin = vi.fn(); runner.on('finished', fin);
    await runner.start();
    await runUntil(() => fin.mock.calls.length > 0);
    expect(events.filter((e) => e.startsWith('start:tpl')).length).toBeGreaterThanOrEqual(3);
    runner.dispose();
  });

  it('treats an empty beat as a failure', async () => {
    const nextBeat = vi.fn(async () => response({ id: 'x', move: 'explain', narration: '  ', ops: [] }));
    const { runner, events } = setup({ nextBeat }, { prebuilt: true, n: 1 });
    await runner.start();
    expect(events[0]).toBe('start:seed0');
    runner.dispose();
  });

  it('plays the server\'s own fallback beat as a seed beat', async () => {
    const { api } = fakeApi({ make: (r) => beat(`srv${r.seedIndex}`) });
    const nextBeat = vi.fn(async (r: NextBeatRequest) => response(beat(`srv${r.seedIndex}`), { fallback: true, fallback_reason: 'LLM down' }));
    const { runner } = setup({ nextBeat }, { n: 2 });
    void api;
    const fb = vi.fn(); runner.on('fallback', fb);
    await runner.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(fb).toHaveBeenCalledWith(expect.objectContaining({ reason: 'LLM down' }));
    expect(runner.getState().lastSource).toBe('seed');
    runner.dispose();
  });
});

describe('BeatRunner: remediation (seedAdvance) and checks', () => {
  it('rewinds the plan by seedAdvance', async () => {
    // beat for seed 2 says "go back two seeds" → the next request is for seed 2+1-2 = 1
    let rewound = false;
    const { api, reqs } = fakeApi({ advance: (r) => { if (r.seedIndex === 2 && !rewound) { rewound = true; return -2; } return 0; } });
    const { runner, events } = setup(api, { n: 6 });
    await runner.start();
    await runUntil(() => events.filter((e) => e.startsWith('start:')).length >= 5);
    expect(reqs.map((r) => r.seedIndex).slice(0, 6)).toEqual([0, 1, 2, 1, 2, 3]);
    runner.dispose();
  });

  it('can skip ahead with a positive seedAdvance', async () => {
    const { api, reqs } = fakeApi({ advance: (r) => (r.seedIndex === 0 ? 2 : 0) });
    const { runner } = setup(api, { n: 6 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(reqs.map((r) => r.seedIndex).slice(0, 3)).toEqual([0, 3, 4]);
    runner.dispose();
  });

  it('stops rewinding after three remediation beats in a row', async () => {
    const { api, reqs } = fakeApi({ advance: () => -1 });          // always "stay on this seed"
    const { runner } = setup(api, { n: 3, prefetch: 1 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(15_000);
    const seq = reqs.map((r) => r.seedIndex);
    expect(Math.max(...seq)).toBeGreaterThanOrEqual(1);
    expect(seq.filter((x) => x === 0).length).toBeLessThanOrEqual(4);
    runner.dispose();
  });

  const checkBeat = (id: string): Beat => beat(id, { move: 'ask_class', question: { id: `q-${id}`, type: 'mcq', text: 'Which is bigger?', options: ['1/2', '1/3'], answer: '1/2', marks: 1, skill: 'compare' } });
  it('opens the check after the narration, waits for the class result and passes it to the next beat', async () => {
    const { api, reqs } = fakeApi({ make: (r) => (r.seedIndex === 0 ? checkBeat('c0') : beat(`ai${r.seedIndex}`)) });
    const { runner, events } = setup(api, { n: 5 });
    const checks: string[] = []; runner.on('check', (c) => checks.push(c.question.id));
    await runner.start();
    await runUntil(() => checks.length > 0);
    expect(runner.getState().status).toBe('check');
    await vi.advanceTimersByTimeAsync(3000);
    expect(events.some((e) => e === 'start:ai1')).toBe(false);          // it waits for the poll
    runner.submitCheck({ questionId: 'q-c0', skill: 'compare', total: 10, correct: 4, wrongByOption: { '1/3': 6 } });
    expect(runner.getState().lastCheck?.correct).toBe(4);
    await runUntil(() => events.some((e) => e.startsWith('start:ai') && e !== 'start:ai0'));
    const afterCheck = reqs.filter((r) => r.lastCheck);
    expect(afterCheck.length).toBeGreaterThan(0);
    expect(afterCheck[0].lastCheck).toMatchObject({ questionId: 'q-c0', correct: 4, total: 10 });
    expect(afterCheck[0].seedIndex).toBe(1);                              // the beats prepared before the result were thrown away and rewritten
    expect(reqs.filter((r) => r.lastCheck).length).toBe(1);               // it is sent once
    runner.dispose();
  });

  it('think time counts down, can be skipped, and the next beat waits for it', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, r.seedIndex === 0 ? { thinkSec: 4 } : {}) });
    const { runner, events } = setup(api, { n: 3 });
    const lefts: number[] = [];
    runner.on('state', (s) => { if (s.think && lefts[lefts.length - 1] !== s.think.left) lefts.push(s.think.left); });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    await vi.advanceTimersByTimeAsync(1100);
    expect(runner.getState().status).toBe('think');
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.includes('start:ai1')).toBe(false);
    runner.skipWait();
    await vi.advanceTimersByTimeAsync(800);
    expect(events.includes('start:ai1')).toBe(true);
    expect(lefts.slice(0, 3)).toEqual([4, 3, 2]);
    runner.dispose();
  });

  it('gives ask_class beats a default think time', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, r.seedIndex === 0 ? { move: 'ask_class' } : {}) });
    const { runner, events } = setup(api, { n: 3, defaultThinkSec: 3 });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    await vi.advanceTimersByTimeAsync(1500);
    expect(runner.getState().think?.total).toBe(3);
    runner.dispose();
  });

  it('announces a cold call (first name) when the beat starts', async () => {
    const callOn = { student_id: 's1', first_name: 'Ravi', why: 'confidence' as const };
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, r.seedIndex === 1 ? { move: 'cold_call', callOn } : {}) });
    const { runner, events } = setup(api, { n: 3, defaultThinkSec: 1, coldCallWaitSec: 2 });
    const calls: string[] = []; runner.on('callon', (c) => calls.push(c.callOn.first_name));
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    expect(calls).toEqual(['Ravi']);
    runner.dispose();
  });

  it('refetches prepared beats when the number of "I am lost" presses jumps', async () => {
    const { api, reqs } = fakeApi();
    const { runner, events } = setup(api, { n: 8 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    await vi.advanceTimersByTimeAsync(5);
    const before = reqs.length;
    runner.setLostCount(1);                                // a single press: ignored
    await vi.advanceTimersByTimeAsync(5);
    expect(reqs.length).toBe(before);
    runner.setLostCount(4);
    await vi.advanceTimersByTimeAsync(5);
    expect(reqs.length).toBeGreaterThan(before);
    const redo = reqs.slice(before).find((r) => r.lostCount === 4);
    expect(redo?.seedIndex).toBe(1);
    runner.dispose();
  });
});

describe('BeatRunner: offline pack', () => {
  it('teaches the whole lesson from the blueprint without touching the network', async () => {
    const { api, nextBeat } = fakeApi();
    const { runner, events } = setup(api, { prebuilt: true, n: 3, online: () => false });
    const fin = vi.fn(); runner.on('finished', fin);
    expect(runner.getState().offline).toBe(true);
    await runner.start();
    await runUntil(() => fin.mock.calls.length > 0);
    expect(nextBeat).not.toHaveBeenCalled();
    expect(events.filter((e) => e.startsWith('start:'))).toEqual(['start:seed0', 'start:seed1', 'start:seed2']);
    expect(runner.getState().fallbacks).toBe(0);           // using the pack on purpose is not a failure
    runner.dispose();
  });

  it('switches to the pack when the internet drops in the middle of the lesson', async () => {
    let online = true;
    const { api, nextBeat } = fakeApi();
    const { runner, events } = setup(api, { prebuilt: true, n: 8, online: () => online, prefetch: 1 });
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    online = false;
    await runUntil(() => events.some((e) => e.startsWith('start:seed')));
    const calls = nextBeat.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(nextBeat.mock.calls.length).toBe(calls);
    runner.dispose();
  });

  it('offlineOnly forces the pack even with a connection', async () => {
    const { api, nextBeat } = fakeApi();
    const { runner } = setup(api, { prebuilt: true, offlineOnly: true });
    await runner.start();
    expect(nextBeat).not.toHaveBeenCalled();
    runner.dispose();
  });
});

describe('BeatRunner: transport', () => {
  it('pauses inside a beat and carries on from the same word', async () => {
    const { api } = fakeApi();
    const { runner, spoken, events } = setup(api, { n: 3, wpm: 150 });
    void spoken;
    await runner.start();
    await vi.advanceTimersByTimeAsync(300);
    const w = runner.lessonPlayer!.state.word;
    expect(w).toBeGreaterThanOrEqual(0);
    runner.pause();
    expect(runner.getState().status).toBe('paused');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runner.lessonPlayer!.state.word).toBe(w);
    expect(events.includes('end:ai0')).toBe(false);
    runner.resume();
    expect(runner.getState().status).toBe('playing');
    await runUntil(() => events.includes('end:ai0'));
    runner.dispose();
  });

  it('pause between beats holds the next beat until resume', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, { thinkSec: 2 }) });
    const { runner, events } = setup(api, { n: 4 });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    runner.pause();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(events.includes('start:ai1')).toBe(false);
    expect(runner.getState().think?.left).toBeGreaterThan(0);          // the think time froze too
    runner.resume();
    await runUntil(() => events.includes('start:ai1'));
    runner.dispose();
  });

  it('repeat plays the current beat again without re-asking its check', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, { thinkSec: 30 }) });
    const { runner, spoken, events } = setup(api, { n: 3 });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    const n = spoken.length;
    runner.repeat();
    await runUntil(() => events.filter((e) => e === 'end:ai0').length === 2);
    expect(spoken[n].text).toContain('ai0');
    expect(events.filter((e) => e === 'start:ai0').length).toBe(1);      // same beat, not a new one
    runner.dispose();
  });

  it('repeat inside a beat restarts it', async () => {
    const { api } = fakeApi();
    const { runner, spoken, events } = setup(api, { n: 3, wpm: 150 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(120);
    expect(events.includes('end:ai0')).toBe(false);
    const n = spoken.length;
    runner.repeat();
    expect(spoken.length).toBe(n + 1);
    expect(spoken[n].text).toContain('ai0');
    runner.dispose();
  });

  it('skip cuts the beat and starts the next one', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 4, wpm: 100 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(300);
    runner.skip();
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toContain('start:ai1');
    expect(events).not.toContain('end:ai0');
    runner.dispose();
  });

  it('slower and faster change the speaking pace', async () => {
    const { api } = fakeApi();
    const { runner, spoken, events } = setup(api, { n: 4 });
    await runner.start();
    const base = runner.getState().pace;
    expect(runner.slower()).toBeCloseTo(base - 0.1, 5);
    expect(runner.slower()).toBeCloseTo(base - 0.2, 5);
    expect(runner.faster()).toBeCloseTo(base - 0.1, 5);
    await runUntil(() => spoken.length >= 2);
    expect(spoken[spoken.length - 1].rate).toBeCloseTo(base - 0.1, 5);
    for (let i = 0; i < 20; i++) runner.slower();
    expect(runner.getState().pace).toBeGreaterThanOrEqual(0.6);
    runner.dispose();
  });

  it('stop halts everything and resume brings the teacher back', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 4 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(100);
    runner.stop();
    expect(runner.getState().status).toBe('stopped');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(events.filter((e) => e.startsWith('start:')).length).toBe(1);
    runner.resume();
    await runUntil(() => events.includes('start:ai1'));
    runner.dispose();
  });

  it('stop between beats then resume starts the next beat', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, { thinkSec: 3 }) });
    const { runner, events } = setup(api, { n: 4 });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    runner.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(events.includes('start:ai1')).toBe(false);
    runner.resume();
    await runUntil(() => events.includes('start:ai1'));
    runner.dispose();
  });
});

describe('BeatRunner: another way, recap, language, questions', () => {
  it('"explain another way" discards the prepared beats and asks again for the same seed', async () => {
    const { api, reqs } = fakeApi();
    const { runner, events } = setup(api, { n: 8 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    await vi.advanceTimersByTimeAsync(5);
    runner.explainAnotherWay();
    await vi.advanceTimersByTimeAsync(50);
    const again = reqs.filter((r) => (r as NextBeatRequest & { intent?: string }).intent === 'reexplain');
    expect(again.length).toBe(1);
    expect(again[0].seedIndex).toBe(0);
    expect(again[0].lostCount).toBeGreaterThanOrEqual(1);
    expect(events.filter((e) => e.startsWith('start:')).length).toBe(2);   // the original and the new explanation
    runner.dispose();
  });

  it('skip to recap jumps to the recap seed', async () => {
    const { api, reqs } = fakeApi();
    const bp = blueprint(8, { moves: { 6: 'recap', 7: 'exit' } });
    const { runner, events } = setup(api, { blueprint: bp });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    runner.skipToRecap();
    await vi.advanceTimersByTimeAsync(50);
    expect(reqs.some((r) => r.seedIndex === 6)).toBe(true);
    expect(events.includes('start:ai6')).toBe(true);
    runner.dispose();
  });

  it('skip to recap uses the blueprint recap when the plan has none', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 5 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    runner.skipToRecap();
    await vi.advanceTimersByTimeAsync(50);
    expect(runner.currentBeat?.move).toBe('recap');
    expect(runner.currentBeat?.narration).toContain('Same denominator first');
    expect(events.some((e) => e.startsWith('start:recap'))).toBe(true);
    runner.dispose();
  });

  it('language switch inside a beat re-speaks it in that language', async () => {
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, { translations: { hi: 'यह एक छोटा वाक्य है जो कक्षा के लिए बोला जाएगा आज।' } }) });
    const { runner, spoken, events } = setup(api, { n: 4 });
    await runner.start();
    await vi.advanceTimersByTimeAsync(60);
    runner.setLang('hi');
    expect(runner.getState().lang).toBe('hi');
    const last = spoken[spoken.length - 1];
    expect(last.lang).toBe('hi');
    expect(last.text).toContain('कक्षा');
    await runUntil(() => events.includes('start:ai1'));
    expect(spoken[spoken.length - 1].lang).toBe('hi');                    // later beats come in Hindi too
    runner.dispose();
  });

  it('language switch is sent to the teacher brain for the next beats', async () => {
    const { api, reqs } = fakeApi();
    const { runner, events } = setup(api, { n: 6 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    runner.setLang('te');
    await runUntil(() => events.includes('start:ai1'));
    await vi.advanceTimersByTimeAsync(10);
    expect(reqs.some((r) => r.lang === 'te')).toBe(true);
    runner.dispose();
  });

  it('a student question is answered at the next beat boundary and does not move the plan', async () => {
    const answerAndDraw = vi.fn(async () => ({ beat: beat('ans1', { move: 'example' }), cost_inr: 0.2 }));
    const { api, reqs } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`) });
    const { runner, events } = setup({ ...api, answerAndDraw }, { n: 6, wpm: 150 });
    await runner.start();
    await runUntil(() => events.includes('start:ai0'));
    expect(await runner.answerQuestion('Why do we need the same denominator?', { student_id: 'st1' })).toBe(true);
    expect(answerAndDraw).toHaveBeenCalledWith(expect.objectContaining({ question: 'Why do we need the same denominator?', student_id: 'st1', org_id: 'org' }));
    await runUntil(() => events.includes('start:ans1'));
    const starts = events.filter((e) => e.startsWith('start:'));
    expect(starts.indexOf('start:ans1')).toBe(starts.indexOf('start:ai0') + 1);
    expect(runner.currentBeat?.move).toBe('answer');
    await runUntil(() => events.includes('start:ai1'));
    expect(reqs.filter((r) => r.seedIndex === 1).length).toBe(1);        // seed 1 was not consumed by the answer
    runner.dispose();
  });

  it('an answer cuts short the wait for think time', async () => {
    const answerAndDraw = vi.fn(async () => ({ beat: beat('ans2') }));
    const { api } = fakeApi({ make: (r) => beat(`ai${r.seedIndex}`, { thinkSec: 20 }) });
    const { runner, events } = setup({ ...api, answerAndDraw }, { n: 4 });
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    await vi.advanceTimersByTimeAsync(1200);
    await runner.answerQuestion('what is a numerator?');
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.includes('start:ans2')).toBe(true);
    runner.dispose();
  });

  it('answerQuestion reports failure when the brain cannot answer or the board is offline', async () => {
    const answerAndDraw = vi.fn(async () => { throw new Error('nope'); });
    const { api } = fakeApi();
    const a = setup({ ...api, answerAndDraw }, { n: 3 });
    await a.runner.start();
    expect(await a.runner.answerQuestion('hello?')).toBe(false);
    a.runner.dispose();
    const b = setup({ ...api, answerAndDraw }, { n: 3, online: () => false, prebuilt: true });
    await b.runner.start();
    expect(await b.runner.answerQuestion('hello?')).toBe(false);
    expect(answerAndDraw).toHaveBeenCalledTimes(1);
    b.runner.dispose();
  });
});

describe('BeatRunner: robustness', () => {
  it('still speaks when the layout engine throws', async () => {
    const { api } = fakeApi();
    const bad = () => { throw new Error('layout not ready'); };
    const { runner, spoken, events } = setup(api, { n: 2, beatToSegment: bad });
    const warns: string[] = []; runner.on('warning', (m) => warns.push(m));
    await runner.start();
    await runUntil(() => events.includes('end:ai0'));
    expect(spoken[0].text).toContain('ai0');
    expect(warns[0]).toMatch(/layout/);
    runner.dispose();
  });

  it('a voice that never finishes cannot hold the lesson', async () => {
    const stuck: TTSProvider = { name: 'stuck', speak: () => { let res!: () => void; const done = new Promise<void>((r) => { res = r; }); return { done, cancel: () => res(), pause() {}, resume() {} }; } };
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 3, tts: stuck });
    await runner.start();
    await runUntil(() => events.includes('start:ai1'), 90_000);
    runner.dispose();
  });

  it('a voice that throws is skipped silently', async () => {
    const broken: TTSProvider = { name: 'broken', speak: () => { throw new Error('no audio device'); } };
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 2, tts: broken });
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    runner.dispose();
  });

  it('dispose stops all work', async () => {
    const { api, nextBeat } = fakeApi();
    const { runner } = setup(api, { n: 6 });
    await runner.start();
    runner.dispose();
    const calls = nextBeat.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(nextBeat.mock.calls.length).toBe(calls);
  });

  it('an empty blueprint finishes straight away', async () => {
    const { api } = fakeApi();
    const { runner } = setup(api, { n: 0 });
    const fin = vi.fn(); runner.on('finished', fin);
    await runner.start();
    expect(fin).toHaveBeenCalled();
    runner.dispose();
  });

  it('beat logging gets one entry per beat', async () => {
    const { api } = fakeApi();
    const log = vi.fn();
    const { runner, events } = setup(api, { n: 3, log });
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ beat_id: 'ai0', source: 'ai', seed_index: 0, org_id: 'org', fallback: false }));
    runner.dispose();
  });

  it('a throwing log or listener does not stop the lesson', async () => {
    const { api } = fakeApi();
    const { runner, events } = setup(api, { n: 2, log: () => { throw new Error('log down'); } });
    runner.on('beat-start', () => { throw new Error('listener bug'); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await runner.start();
    await runUntil(() => events.includes('start:ai1'));
    runner.dispose();
  });

  it('passes private cards in the beat payload to the beat-start event', async () => {
    const cards = [{ student_id: 'st1', kind: 'easier', text: 'Try 1/2 + 1/2 first' }, { student_id: '', kind: 'x', text: 'bad' }];
    const { api } = fakeApi({ make: (r) => ({ ...beat(`ai${r.seedIndex}`), cards } as Beat) });
    const { runner } = setup(api, { n: 2 });
    const got: unknown[] = []; runner.on('beat-start', (b) => got.push(b.cards));
    await runner.start();
    expect(got[0]).toEqual([{ student_id: 'st1', kind: 'easier', text: 'Try 1/2 + 1/2 first' }]);
    runner.dispose();
  });
});

describe('helpers', () => {
  it('normalizeBeat fixes a beat with no id / ops and rejects an empty narration', () => {
    expect(normalizeBeat({ narration: 'Hello there class' } as Beat, 's1', 'explain', 3)).toMatchObject({ id: 's1-3', move: 'explain', ops: [] });
    expect(normalizeBeat({ id: 'a', move: 'hook', narration: ' ', ops: [] }, 's', 'explain', 1)).toBeNull();
    expect(normalizeBeat(null, 's', 'explain', 1)).toBeNull();
  });
  it('template and recap beats are safe to play', () => {
    expect(templateBeat({ topic: 'x' }, 1).thinkSec).toBe(5);
    expect(recapBeat(blueprint(1), 1).ops[0].op).toMatchObject({ op: 'recap', points: ['Same denominator first'] });
  });
  it('guardedTTS cuts a stuck voice but not one that is paused', async () => {
    let cancelled = false;
    const inner: TTSProvider = { name: 'x', speak: () => ({ done: new Promise<void>(() => {}), cancel: () => { cancelled = true; }, pause() {}, resume() {} }) };
    const h = guardedTTS(inner).speak('one two three', { lang: 'en' });
    h.pause();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(cancelled).toBe(false);
    h.resume();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(cancelled).toBe(true);
  });
});
