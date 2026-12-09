// Board engine — public surface (see docs/classroom-ai/CONTRACT.md, owner A).
export { BoardEngine } from './engine';
export type { BoardState, BoardPage, BoardElement, Decoration, DrawableCommand, ZoomRegion, BoardColour } from './engine';
export { BoardStage } from './BoardStage';
export type { BoardStageProps } from './BoardStage';
export type { PollTally } from './elements/types';
export { LessonPlayer, clockTTS, replayDurationMs, speechDurationMs, wordDurationMs, SEGMENT_BEAT_MS } from './player';
export type { PlayerState, Variant } from './player';
export { DIAGRAM_IDS, diagramLabels } from './diagrams';
export { SIM_IDS } from './sims';
export { BOARD_ASSETS } from './elements/Cards';
export { compileExpr, evalExpr, ExprError } from './expr';
export { estimateBox, boxesOverlap } from './layout';
// Layout engine + board critic (semantic ops → positioned commands).
export { compileBeat, critiqueScene, beatToSegment, newLayoutState } from './layout/index';
export type { Critique, CritiqueOptions, CritiqueRule, Problem, BeatSegment } from './layout/index';
