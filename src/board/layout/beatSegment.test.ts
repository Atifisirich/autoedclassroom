import { describe, expect, it } from 'vitest';
import { words, type LessonScript } from '../../shared/types';
import type { Beat } from '../../shared/teaching/types';
import { validateScript } from '../../shared/lesson/validate';
import { LessonPlayer, clockTTS } from '../player';
import { beatToSegment, critiqueScene, newLayoutState } from './index';

const beat = (id: string, over: Partial<Beat> = {}): Beat => ({
  id, move: 'explain', narration: 'Half of a roti is one slice out of two equal slices. Look at the fraction one over two.',
  ops: [
    { at: 0, op: { op: 'title', text: 'Halves' } },
    { at: 3, op: { op: 'line', id: `${id}-l`, text: 'Half of a roti', role: 'rule' } },
    { at: 11, op: { op: 'math', id: `${id}-m`, latex: '\\frac{1}{2}' } },
    { at: 13, op: { op: 'circle', target: `${id}-m`, colour: 'red' } },
  ], ...over,
});

describe('beatToSegment', () => {
  it('turns a beat into a Segment the existing player can play', async () => {
    const r1 = beatToSegment(beat('b1'));
    const r2 = beatToSegment(beat('b2', { move: 'ask_class', question: { id: 'q1', type: 'mcq', text: 'Which is half?', options: ['1/2', '1/3'], answer: '1/2', marks: 1 }, thinkSec: 5, translations: { hi: 'आधा' } }), r1.state);
    expect(r1.segment).toMatchObject({ id: 'b1', kind: 'step', title: 'Halves', narration: beat('b1').narration });
    expect(r2.segment).toMatchObject({ kind: 'check', question: 'q1', translations: { hi: 'आधा' } });
    expect(r2.holds).toContainEqual({ at: words(beat('b2').narration).length, ms: 5000 });
    expect(r2.questions.q1.text).toBe('Which is half?');
    expect(r2.warnings).toEqual([]);
    const script: LessonScript = { v: 1, title: 'Halves', board: 'CBSE', grade: 6, subject: 'Maths', language: 'en', skills: [], segments: [r1.segment, r2.segment], questions: r2.questions, recap: { points: ['Half is 1/2'] } };
    const checks = validateScript(script);
    expect(checks.errors.filter((e) => !/^Structure|alternative explanations/.test(e))).toEqual([]);   // only the lesson-shape rules complain: it is two beats, not a lesson
    const player = new LessonPlayer(script, { tts: clockTTS(10000) });
    player.goto(1);
    const pages = player.engine.getState().pages;
    expect(pages.flatMap((p) => p.elements).length).toBeGreaterThanOrEqual(3);
  });

  it('threads layout state through consecutive beats without overlaps', () => {
    let state = newLayoutState();
    for (let i = 0; i < 6; i++) {
      const r = beatToSegment(beat(`b${i}`), state);
      expect(critiqueScene(r.segment.commands, { initial: state, narrationWords: words(r.segment.narration).length }).errors).toEqual([]);
      state = r.state;
    }
    expect(state.page).toBeGreaterThan(0);
  });
});
