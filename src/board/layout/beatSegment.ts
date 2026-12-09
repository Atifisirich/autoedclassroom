// Beat → Segment: lets the existing LessonPlayer play a live-teacher beat unchanged.
import { words, type Question, type Segment, type SegmentKind } from '../../shared/types';
import type { Beat, LayoutState, Move } from '../../shared/teaching/types';
import { clean, newLayoutState } from './common';
import { compileBeat } from './compile';

const KIND: Record<Move, SegmentKind> = {
  hook: 'hook', prior: 'prior', explain: 'step', example: 'worked', worked: 'worked', ask_class: 'check', cold_call: 'check',
  pair_task: 'you_try', reexplain: 'step', prerequisite: 'prior', challenge: 'you_try', summarise: 'recap', transition: 'step',
  recap: 'recap', exit: 'exit', answer: 'step',
};

export interface BeatSegment {
  segment: Segment;
  /** Layout state to pass to the next beat. */
  state: LayoutState;
  warnings: string[];
  /** Natural pauses (word index, ms) for players that support them; the thinking time after the beat is included. */
  holds: { at: number; ms: number }[];
  /** The beat's check question, keyed by id, to merge into the lesson's `questions`. */
  questions: Record<string, Question>;
}

function titleOf(beat: Beat): string {
  for (const p of beat.ops) {
    const o = p.op;
    if (o.op === 'title' && clean(o.text)) return clean(o.text);
  }
  const first = clean(beat.narration).split(/(?<=[.?!])\s/)[0] ?? '';
  return first.length > 60 ? `${first.slice(0, 58)}…` : first || beat.move;
}

export function beatToSegment(beat: Beat, state: LayoutState = newLayoutState()): BeatSegment {
  const n = words(beat.narration).length;
  const compiled = compileBeat(beat.ops, state, n);
  const holds = [...(compiled.holds ?? [])];
  if (beat.thinkSec && beat.thinkSec > 0) holds.push({ at: n, ms: Math.round(beat.thinkSec * 1000) });
  const segment: Segment = {
    id: beat.id,
    kind: KIND[beat.move] ?? 'step',
    title: titleOf(beat),
    narration: beat.narration,
    commands: compiled.commands,
  };
  if (beat.translations && (beat.translations.hi || beat.translations.te)) segment.translations = { ...beat.translations };
  if (beat.question) segment.question = beat.question.id;
  if (beat.sources?.length) segment.sources = beat.sources.map((s) => ({ ...s }));
  return { segment, state: compiled.state, warnings: compiled.warnings, holds, questions: beat.question ? { [beat.question.id]: beat.question } : {} };
}
