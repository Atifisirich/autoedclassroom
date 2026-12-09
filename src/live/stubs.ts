// Thin stand-ins for the parts of the Teaching Engine v2 that other builders own. They exist so the live runtime
// compiles and degrades gracefully while those parts are missing: `deps.ts` only falls back to these when the real
// export is not there. Every stub throws "not ready" (the BeatRunner then uses the blueprint's pre-built beats).
import type { Beat, Blueprint, LayoutState, NextBeatRequest, NextBeatResponse, TeacherPersona } from '../shared/teaching/types';
import type { Segment } from '../shared/types';

const notReady = (what: string): never => { throw new Error(`${what} is not ready yet`); };

export const stubNewLayoutState = (): LayoutState => notReady('The board layout engine (newLayoutState)');
export const stubBeatToSegment = (_beat: Beat, _state: LayoutState): { segment: Segment; state: LayoutState } => notReady('The board layout engine (beatToSegment)');
export const stubNextBeat = async (_req: NextBeatRequest): Promise<NextBeatResponse> => notReady('The teacher brain (api.nextBeat)');
export const stubAnswerAndDraw = async (_req: AnswerRequest): Promise<AnswerResponse> => notReady('The teacher brain (api.answerAndDraw)');
export const stubBlueprintGet = async (_id: string): Promise<BlueprintRecord> => notReady('The teacher brain (api.blueprintGet)');

/** Request for "a student asked a question: answer it aloud and draw it". Extra fields are ignored by older servers. */
export interface AnswerRequest {
  org_id: string; section_id: string; blueprint_id?: string; blueprint?: Blueprint;
  question: string; lang: 'en' | 'hi' | 'te'; persona: TeacherPersona;
  history: NextBeatRequest['history']; student_id?: string;
}
export interface AnswerResponse { beat: Beat; provider?: string; cost_inr?: number; flagged?: boolean }
/** A stored blueprint. The server may return the bare Blueprint or a row that wraps it. */
export type BlueprintRecord = Blueprint | { id?: string; blueprint: Blueprint; tier?: 'A' | 'B'; status?: string; title?: string };
