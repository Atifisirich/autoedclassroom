import { describe, expect, it } from 'vitest';
import {
  FALLBACK_PROCTOR_LIMIT, LOST_COOLDOWN_MS, SNAPSHOT_MAX_BYTES, VOICE_NOTE_MAX_BYTES, applyProctor, buildAnswer, buildAnswers, buildPages, bulletPoints, captionFor,
  countAnswered, cursorChanged, dataCounts, dataUrlBytes, draftsFromAnswers, firstName, fitWithin, flashcards, formatClock, goalFraction, goalLine, greeting,
  initialProctor, isAnswered, kindPattern, levelLabel, lostCooldownLeft, masteryLabel, mindMapLayout, proctorMessage, proctorVerdict, remainingMs, replayMinutes,
  sameAnswer, shouldAutoSubmit, shouldLogProctor, splitCaption, statusLabel, timerTone, trendPoints, trendSentence, type ProctorState,
} from './helpers';
import { STRINGS, STRING_KEYS, asLang, tr } from './strings';
import { clampView, zoomAbout } from './ZoomPan';

describe('worksheet level labels', () => {
  it('shows levels neutrally as Practice A / B / C', () => {
    expect(levelLabel('support')).toBe('Practice A');
    expect(levelLabel('core')).toBe('Practice B');
    expect(levelLabel('stretch')).toBe('Practice C');
  });
  it('never leaks the internal level name', () => {
    for (const l of ['support', 'core', 'stretch', 'remedial', '', null, undefined]) {
      const label = levelLabel(l as any);
      expect(label).toMatch(/^Practice( [ABC])?$/);
      expect(label.toLowerCase()).not.toContain('support');
      expect(label.toLowerCase()).not.toContain('stretch');
    }
  });
  it('labels statuses in plain words', () => {
    expect(statusLabel('assigned').text).toBe('To do');
    expect(statusLabel('verified')).toEqual({ text: 'Checked by teacher', tone: 'green' });
    expect(statusLabel('odd')).toEqual({ text: 'odd', tone: '' });
  });
});

describe('worksheet answers payload', () => {
  const qs = [{ id: 'q1', type: 'mcq' }, { id: 'q2', type: 'numeric' }, { id: 'q3', type: 'steps' }, { id: 'q4', type: 'long' }, { id: 'q5', type: 'short' }] as const;
  it('sends a trimmed string for mcq / numeric / short / long', () => {
    expect(buildAnswer({ type: 'mcq' }, { text: ' 3/4 ' })).toBe('3/4');
    expect(buildAnswer({ type: 'long' }, { text: 'Because\nit is.' })).toBe('Because\nit is.');
    expect(buildAnswer({ type: 'numeric' }, undefined)).toBe('');
  });
  it('sends { final, steps } for steps questions and drops blank lines', () => {
    expect(buildAnswer({ type: 'steps' }, { steps: [' 2x = 10 ', '', '  ', 'x = 5'], final: ' 5 ' })).toEqual({ final: '5', steps: ['2x = 10', 'x = 5'] });
    expect(buildAnswer({ type: 'steps' }, undefined)).toEqual({ final: '', steps: [] });
  });
  it('builds one entry per question, including unanswered ones', () => {
    const out = buildAnswers([...qs], { q1: { text: 'B' }, q3: { steps: ['a'], final: '7' } });
    expect(out).toEqual({ q1: 'B', q2: '', q3: { final: '7', steps: ['a'] }, q4: '', q5: '' });
    expect(countAnswered(out)).toBe(2);
  });
  it('knows what counts as answered (pen work counts too)', () => {
    expect(isAnswered('')).toBe(false);
    expect(isAnswered('', 2)).toBe(true);
    expect(isAnswered(undefined)).toBe(false);
    expect(isAnswered({ final: '', steps: [] })).toBe(false);
    expect(isAnswered({ final: '', steps: ['x = 2'] })).toBe(true);
    expect(isAnswered({ final: '4', steps: [] })).toBe(true);
  });
  it('turns saved answers back into drafts (reload / exam resume)', () => {
    const drafts = draftsFromAnswers([...qs], { q1: 'B', q2: 12, q3: { final: '5', steps: ['2x = 10', 5] }, q5: { final: 'legacy' } });
    expect(drafts).toEqual({ q1: { text: 'B' }, q2: { text: '12' }, q3: { final: '5', steps: ['2x = 10', '5'] }, q5: { text: 'legacy' } });
    expect(draftsFromAnswers([...qs], null)).toEqual({});
    expect(draftsFromAnswers([{ id: 'q3', type: 'steps' }], { q3: '9' })).toEqual({ q3: { final: '9', steps: [] } });
    // round trip
    expect(buildAnswers([...qs], drafts)).toEqual({ q1: 'B', q2: '12', q3: { final: '5', steps: ['2x = 10', '5'] }, q4: '', q5: 'legacy' });
  });
  it('sends stylus pages only for questions that have ink', () => {
    const stroke = { c: '#000', w: 0.004, p: [[0, 0], [1, 1]] };
    expect(buildPages({ q3: [stroke], q4: [], q5: undefined })).toEqual([{ question_id: 'q3', strokes: [stroke] }]);
    expect(buildPages({})).toEqual([]);
  });
});

describe('exam clock', () => {
  const t0 = Date.parse('2026-03-02T09:00:00Z');
  it('counts down to the server deadline and never goes negative', () => {
    expect(remainingMs('2026-03-02T09:30:00Z', t0)).toBe(30 * 60_000);
    expect(remainingMs(new Date(t0 + 5000), t0)).toBe(5000);
    expect(remainingMs(t0 - 1, t0)).toBe(0);
    expect(remainingMs('not a date', t0)).toBe(0);
  });
  it('formats the clock', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(999)).toBe('00:01');
    expect(formatClock(65_000)).toBe('01:05');
    expect(formatClock(3_600_000 + 61_000)).toBe('1:01:01');
    expect(formatClock(-50)).toBe('00:00');
  });
  it('changes tone near the end', () => {
    expect(timerTone(10 * 60_000)).toBe('ok');
    expect(timerTone(5 * 60_000)).toBe('soon');
    expect(timerTone(60_000)).toBe('last');
  });
  it('hands in exactly when time is up', () => {
    const base = { deadline: t0 + 1000, submitted: false, submitting: false };
    expect(shouldAutoSubmit({ ...base, now: t0 })).toBe(false);
    expect(shouldAutoSubmit({ ...base, now: t0 + 999 })).toBe(false);
    expect(shouldAutoSubmit({ ...base, now: t0 + 1000 })).toBe(true);
    expect(shouldAutoSubmit({ ...base, now: t0 + 60_000 })).toBe(true);
    expect(shouldAutoSubmit({ deadline: '2026-03-02T09:00:01Z', now: t0 + 2000, submitted: false, submitting: false })).toBe(true);
  });
  it('never hands in twice, and never on a broken deadline', () => {
    expect(shouldAutoSubmit({ deadline: t0, now: t0 + 5000, submitted: true, submitting: false })).toBe(false);
    expect(shouldAutoSubmit({ deadline: t0, now: t0 + 5000, submitted: false, submitting: true })).toBe(false);
    expect(shouldAutoSubmit({ deadline: 'garbage', now: t0, submitted: false, submitting: false })).toBe(false);
    expect(shouldAutoSubmit({ deadline: NaN, now: t0, submitted: false, submitting: false })).toBe(false);
  });
});

describe('exam proctoring', () => {
  it('starts clean', () => {
    expect(initialProctor).toEqual({ count: 0, limit: null, last: null });
    expect(proctorVerdict(initialProctor)).toBe('ok');
  });
  it('logs the first event of a burst only (tab switch + blur + fullscreen exit are one act)', () => {
    let s: ProctorState = initialProctor;
    expect(shouldLogProctor(s, 'tab_switch', 1000)).toBe(true);
    s = applyProctor(s, 'tab_switch', 1000);
    expect(shouldLogProctor(s, 'blur', 1100)).toBe(false);
    expect(shouldLogProctor(s, 'fullscreen_exit', 1400)).toBe(false);
    expect(shouldLogProctor(s, 'tab_switch', 1200)).toBe(false);
    expect(shouldLogProctor(s, 'blur', 2500)).toBe(true);
  });
  it('treats paste as its own act, but not twice in a burst', () => {
    const s = applyProctor(initialProctor, 'blur', 1000);
    expect(shouldLogProctor(s, 'paste', 1100)).toBe(true);
    const p = applyProctor(s, 'paste', 1100);
    expect(shouldLogProctor(p, 'paste', 1200)).toBe(false);
    expect(shouldLogProctor(p, 'blur', 1200)).toBe(true);
  });
  it('counts locally when offline, using the fallback limit', () => {
    let s: ProctorState = initialProctor;
    const verdicts: string[] = [];
    for (let i = 1; i <= FALLBACK_PROCTOR_LIMIT + 1; i++) { s = applyProctor(s, 'blur', i * 10_000, null); verdicts.push(proctorVerdict(s)); }
    expect(s.count).toBe(FALLBACK_PROCTOR_LIMIT + 1);
    expect(verdicts).toEqual(['warn', 'warn', 'final', 'submit']);
  });
  it("lets the server's count and limit win", () => {
    let s = applyProctor(initialProctor, 'tab_switch', 1, { count: 1, limit: 5 });
    expect(s).toEqual({ count: 1, limit: 5, last: { kind: 'tab_switch', at: 1 } });
    expect(proctorVerdict(s)).toBe('warn');
    s = applyProctor(s, 'blur', 5000, { count: 5, limit: 5 });
    expect(proctorVerdict(s)).toBe('final');
    s = applyProctor(s, 'blur', 9000, { count: 6, limit: 5 });
    expect(proctorVerdict(s)).toBe('submit');
  });
  it('keeps the known limit if a later call fails, and ignores a nonsense limit', () => {
    let s = applyProctor(initialProctor, 'blur', 1, { count: 1, limit: 2 });
    s = applyProctor(s, 'blur', 5000, null);
    expect(s.count).toBe(2); expect(s.limit).toBe(2); expect(proctorVerdict(s)).toBe('final');
    s = applyProctor(s, 'blur', 9000, { count: 3, limit: 0 });
    expect(s.limit).toBe(2); expect(proctorVerdict(s)).toBe('submit');
  });
  it('explains each event in plain words', () => {
    for (const k of ['tab_switch', 'blur', 'fullscreen_exit', 'paste'] as const) expect(proctorMessage(k).length).toBeGreaterThan(10);
  });
});

describe('live class helpers', () => {
  it('compares poll answers kindly', () => {
    expect(sameAnswer(' Three Quarters ', 'three  quarters')).toBe(true);
    expect(sameAnswer('0.50', '0.5')).toBe(true);
    expect(sameAnswer('1,200', '1200')).toBe(true);
    expect(sameAnswer('photosynthesis', 'respiration|Photosynthesis')).toBe(true);
    expect(sameAnswer('4', '5')).toBe(false);
    expect(sameAnswer('', '')).toBe(false);
    expect(sameAnswer(null, '5')).toBe(false);
    expect(sameAnswer('5', null)).toBe(false);
  });
  it('holds the "I\'m lost" button for 45 seconds', () => {
    expect(LOST_COOLDOWN_MS).toBe(45_000);
    expect(lostCooldownLeft(null, 1000)).toBe(0);
    expect(lostCooldownLeft(1000, 1000)).toBe(45);
    expect(lostCooldownLeft(1000, 31_500)).toBe(15);
    expect(lostCooldownLeft(1000, 46_000)).toBe(0);
    expect(lostCooldownLeft(1000, 99_000)).toBe(0);
  });
  it('re-syncs the mirror only when the cursor really moved', () => {
    expect(cursorChanged(null, { seg: 0 })).toBe(true);
    expect(cursorChanged({ seg: 2, word: 4 }, { seg: 2, variant: 'main', word: 4 })).toBe(false);
    expect(cursorChanged({ seg: 2, word: 4 }, { seg: 2, word: 9 })).toBe(true);
    expect(cursorChanged({ seg: 2 }, { seg: 3 })).toBe(true);
    expect(cursorChanged({ seg: 2 }, { seg: 2, variant: 'alt0' })).toBe(true);
  });
});

describe('images and sizes', () => {
  it('fits a photo inside 1024 px without scaling up', () => {
    expect(fitWithin(4000, 3000, 1024)).toEqual({ w: 1024, h: 768 });
    expect(fitWithin(3000, 4000, 1024)).toEqual({ w: 768, h: 1024 });
    expect(fitWithin(640, 480, 1024)).toEqual({ w: 640, h: 480 });
    expect(fitWithin(0, 10, 1024)).toEqual({ w: 0, h: 0 });
  });
  it('measures data URLs', () => {
    expect(dataUrlBytes('data:text/plain;base64,aGVsbG8=')).toBe(5);
    expect(dataUrlBytes('data:text/plain;base64,aGk=')).toBe(2);
    expect(dataUrlBytes('data:text/plain,hello')).toBe(5);
    expect(VOICE_NOTE_MAX_BYTES).toBe(300 * 1024);
    expect(SNAPSHOT_MAX_BYTES).toBe(15 * 1024);
  });
});

describe('skill map and goals', () => {
  it('uses kind words for mastery', () => {
    expect(masteryLabel('mastered')).toBe('Got it');
    expect(masteryLabel('weak')).toBe('Needs practice');
    expect(masteryLabel('whatever')).toBe('Not started yet');
  });
  it('rewrites mistake patterns gently', () => {
    expect(kindPattern('Forgets to carry the one.')).toBe('Something to watch: remember to carry the one.');
    expect(kindPattern('Confuses area with perimeter')).toContain('sometimes confuses area with perimeter');
    expect(kindPattern('Sign errors in subtraction')).toBe('Something to watch: sign errors in subtraction.');
    expect(kindPattern('  ')).toBe('');
  });
  it('shows goal progress', () => {
    expect(goalLine({ title: 'Fractions', target: 5, done: 2 })).toBe('Fractions: 2 of 5 skills done');
    expect(goalLine({ title: 'Fractions', target: 5, done: 9 })).toBe('Fractions: 5 of 5 skills done');
    expect(goalLine({ title: 'Read daily', target: 0, done: 0 })).toBe('Read daily');
    expect(goalFraction({ target: 4, done: 1 })).toBe(0.25);
    expect(goalFraction({ target: 4, done: 10 })).toBe(1);
    expect(goalFraction({ target: 0, done: 3 })).toBe(0);
  });
  it('plots the trend and skips weeks without data', () => {
    const pts = trendPoints([{ week: 'w1', accuracy: 0 }, { week: 'w2', accuracy: null }, { week: 'w3', accuracy: 1 }], 100, 50, 10);
    expect(pts).toEqual([{ x: 10, y: 40, week: 'w1', accuracy: 0 }, { x: 90, y: 10, week: 'w3', accuracy: 1 }]);
    expect(trendPoints([{ week: 'w1', accuracy: 0.5 }], 100, 50, 10)[0].x).toBe(50);
  });
  it('talks about the trend against the student\'s own past only', () => {
    expect(trendSentence([{ accuracy: 0.5 }])).toContain('Keep practising');
    expect(trendSentence([{ accuracy: 0.5 }, { accuracy: null }, { accuracy: 0.62 }])).toContain('12% more');
    expect(trendSentence([{ accuracy: 0.7 }, { accuracy: 0.5 }])).toContain('normal');
    expect(trendSentence([{ accuracy: 0.7 }, { accuracy: 0.71 }])).toContain('steady');
    for (const t of [[{ accuracy: 0.2 }, { accuracy: 0.9 }], [{ accuracy: 0.9 }, { accuracy: 0.2 }]]) expect(trendSentence(t)).not.toMatch(/class|others|rank|average/i);
  });
});

describe('AI tidy-up shapes', () => {
  it('lays out a mind map from nested nodes', () => {
    const nodes = mindMapLayout({ centre: 'Fractions', nodes: [{ label: 'Parts', children: ['Numerator', 'Denominator'] }, { label: 'Equivalent' }, 'Adding'] }, 600, 400);
    expect(nodes[0]).toEqual({ label: 'Fractions', x: 300, y: 200, parent: null, depth: 0 });
    expect(nodes.filter((n) => n.depth === 1).map((n) => n.label)).toEqual(['Parts', 'Equivalent', 'Adding']);
    expect(nodes.filter((n) => n.depth === 2).map((n) => n.label)).toEqual(['Numerator', 'Denominator']);
    expect(nodes.filter((n) => n.depth === 2).every((n) => nodes[n.parent!].label === 'Parts')).toBe(true);
    for (const n of nodes) { expect(n.x).toBeGreaterThanOrEqual(0); expect(n.x).toBeLessThanOrEqual(600); expect(n.y).toBeGreaterThanOrEqual(0); expect(n.y).toBeLessThanOrEqual(400); }
  });
  it('accepts a flat id/parent list and a single root with children', () => {
    const flat = mindMapLayout({ nodes: [{ id: 'r', label: 'Plants' }, { id: 'a', parent: 'r', label: 'Roots' }, { id: 'b', parent: 'r', label: 'Leaves' }, { id: 'c', parent: 'b', label: 'Stomata' }] });
    expect(flat.map((n) => n.label)).toEqual(['Plants', 'Roots', 'Leaves', 'Stomata']);
    expect(flat[3].parent).toBe(2);
    const single = mindMapLayout({ nodes: [{ text: 'Water cycle', children: [{ text: 'Evaporation' }, { text: 'Rain' }] }] });
    expect(single.map((n) => n.label)).toEqual(['Water cycle', 'Evaporation', 'Rain']);
  });
  it('gives just a centre for empty content', () => {
    expect(mindMapLayout(null)).toHaveLength(1);
    expect(mindMapLayout({ nodes: [] })[0].label).toBe('Main idea');
  });
  it('reads flashcards and bullet points in any of the usual shapes', () => {
    expect(flashcards({ cards: [{ q: 'What is 1/2 of 8?', a: '4' }, { front: 'F', back: 'B' }, { question: 'Q', answer: 'A' }, {}] })).toEqual([{ front: 'What is 1/2 of 8?', back: '4' }, { front: 'F', back: 'B' }, { front: 'Q', back: 'A' }]);
    expect(flashcards(null)).toEqual([]);
    expect(bulletPoints({ recap: { points: ['One', ' Two '] } })).toEqual(['One', 'Two']);
    expect(bulletPoints({ summary: '- First\n• Second\n\nThird' })).toEqual(['First', 'Second', 'Third']);
    expect(bulletPoints({ points: [{ text: 'A' }, 'B', {}] })).toEqual(['A', 'B']);
    expect(bulletPoints({})).toEqual([]);
  });
});

describe('lesson replay', () => {
  const seg = { narration: 'A half is one of two equal parts.', translations: { hi: 'आधा दो बराबर भागों में से एक है।' } };
  it('uses the checked translation when there is one, and says so honestly when there is not', () => {
    expect(captionFor(seg, 'en')).toEqual({ text: seg.narration, translated: false, englishOnly: false });
    expect(captionFor(seg, 'hi')).toEqual({ text: seg.translations.hi, translated: true, englishOnly: false });
    expect(captionFor(seg, 'te')).toEqual({ text: seg.narration, translated: false, englishOnly: true });
    expect(captionFor(null, 'te')).toEqual({ text: '', translated: false, englishOnly: false });
  });
  it('splits the caption at the spoken word', () => {
    expect(splitCaption('one two three four', -1)).toEqual({ said: '', tosay: 'one two three four' });
    expect(splitCaption('one two three four', 1)).toEqual({ said: 'one two', tosay: 'three four' });
    expect(splitCaption('one two three four', 99)).toEqual({ said: 'one two three four', tosay: '' });
    expect(splitCaption('', 3)).toEqual({ said: '', tosay: '' });
  });
  it('splits a translated caption at the same proportion', () => {
    expect(splitCaption('a b c d', 3, 8)).toEqual({ said: 'a b', tosay: 'c d' });
    expect(splitCaption('a b c d', 7, 8)).toEqual({ said: 'a b c d', tosay: '' });
    expect(splitCaption('a b c d', 1, 4)).toEqual({ said: 'a b', tosay: 'c d' });
  });
  it('estimates the replay length', () => {
    const long = { narration: Array(600).fill('word').join(' ') };
    expect(replayMinutes([long, long], 400)).toBe(3);
    expect(replayMinutes([long, long], 400, 1.4)).toBe(2);
    expect(replayMinutes([{ narration: 'short' }])).toBe(1);
    expect(replayMinutes([])).toBe(1);
  });
});

describe('parent data view + small things', () => {
  it('counts stored records per category', () => {
    expect(dataCounts({ notes: [1, 2], skill_map: { a: 1 }, profile: 'x', nothing: null })).toEqual([
      { key: 'notes', label: 'Notes', count: 2 }, { key: 'skill_map', label: 'Skill map', count: 1 }, { key: 'profile', label: 'Profile', count: 1 }, { key: 'nothing', label: 'Nothing', count: 0 },
    ]);
    expect(dataCounts(null)).toEqual([]);
  });
  it('greets by time of day and first name', () => {
    expect(greeting(8)).toBe('morning'); expect(greeting(12)).toBe('afternoon'); expect(greeting(19)).toBe('evening');
    expect(firstName('  Ananya  Reddy ')).toBe('Ananya'); expect(firstName(null)).toBe('');
  });
});

describe('UI strings', () => {
  it('has English for every key and falls back to it', () => {
    for (const k of STRING_KEYS) expect(STRINGS[k].en.length).toBeGreaterThan(0);
    expect(tr('live.lost', 'en')).toBe("I'm lost");
    expect(tr('live.lost', 'hi')).not.toBe(tr('live.lost', 'en'));
    expect(asLang('te')).toBe('te'); expect(asLang('fr')).toBe('en'); expect(asLang(undefined)).toBe('en');
  });
  it('tells students the lost signal is anonymous, in all three languages', () => {
    expect(tr('live.lost.hint', 'en')).toMatch(/anonymous/i);
    expect(tr('live.lost.hint', 'hi')).toContain('गुमनाम');
    expect(tr('live.lost.hint', 'te').length).toBeGreaterThan(5);
  });
  it('never says "support" or ranks anyone in student / parent wording', () => {
    for (const k of STRING_KEYS) expect(STRINGS[k].en).not.toMatch(/\bsupport\b|\brank|topper|\bbetter than\b/i);
  });
});

describe('board zoom', () => {
  it('keeps the board inside its frame', () => {
    expect(clampView({ s: 1, x: 50, y: -20 }, 800, 450)).toEqual({ s: 1, x: 0, y: 0 });
    expect(clampView({ s: 2, x: 100, y: -2000 }, 800, 450)).toEqual({ s: 2, x: 0, y: -450 });
    expect(clampView({ s: 9, x: 0, y: 0 }, 800, 450).s).toBe(4);
  });
  it('zooms about the fingers', () => {
    const v = zoomAbout({ s: 1, x: 0, y: 0 }, 2, 400, 225, 800, 450);
    expect(v).toEqual({ s: 2, x: -400, y: -225 });
    expect(zoomAbout(v, 0.25, 400, 225, 800, 450)).toEqual({ s: 1, x: 0, y: 0 });
  });
});
