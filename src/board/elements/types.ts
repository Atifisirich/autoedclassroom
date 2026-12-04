import type { Question } from '../../shared/types';
import type { BoardElement, BoardEngine, DrawableCommand, DrawableOf } from '../engine';

/** Live answers for the poll on the board. `counts` is keyed by option text (or option index / letter). */
export interface PollTally { counts: Record<string, number>; total: number; answer?: string | null }
export interface StageCtx {
  engine: BoardEngine;
  interactive: boolean;
  questions?: Record<string, Question>;
  pollTally?: PollTally | null;
}
export interface ElProps<T extends DrawableCommand['type']> { el: BoardElement<DrawableOf<T>>; ctx: StageCtx }
