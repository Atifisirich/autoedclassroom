// Board layout engine — public surface. See compile.ts / critic.ts / beatSegment.ts.
export { compileBeat } from './compile';
export { critiqueScene } from './critic';
export type { Critique, CritiqueOptions, CritiqueRule, Problem } from './critic';
export { beatToSegment } from './beatSegment';
export type { BeatSegment } from './beatSegment';
export { newLayoutState } from './common';
export { BOTTOM as LAYOUT_BOTTOM, TOP as LAYOUT_TOP, MAX_ITEMS as LAYOUT_MAX_ITEMS, MIN_FONT as LAYOUT_MIN_FONT } from './common';
