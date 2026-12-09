// The ONE place the live runtime touches code owned by the other builders (layout engine, teacher brain).
// Everything is looked up at call time, so the runtime compiles and runs whether or not those exports exist yet:
// a missing piece falls back to a stub that throws "not ready" and the BeatRunner carries on from the blueprint.
import * as layout from '../board/layout/index';
import { api } from '../lib/api';
import type { Beat, Blueprint, LayoutState, NextBeatRequest, NextBeatResponse, TeacherPersona } from '../shared/teaching/types';
import type { Segment } from '../shared/types';
import {
  stubAnswerAndDraw, stubBeatToSegment, stubBlueprintGet, stubNewLayoutState, stubNextBeat,
  type AnswerRequest, type AnswerResponse, type BlueprintRecord,
} from './stubs';

export type { AnswerRequest, AnswerResponse, BlueprintRecord } from './stubs';

export interface LayoutApi {
  newLayoutState(): LayoutState;
  beatToSegment(beat: Beat, state: LayoutState): { segment: Segment; state: LayoutState };
}
export interface BeatLogEntry {
  org_id: string; section_id: string; blueprint_id?: string; beat_id: string; move: string; seed_index: number;
  source: 'ai' | 'seed' | 'template' | 'answer'; fetch_ms: number; fallback: boolean; fallback_reason?: string; cost_inr: number; provider?: string; lang: string;
}
export interface BlueprintListRow { id: string; title?: string; topic?: string; grade?: number; subject?: string; tier?: 'A' | 'B'; status?: string }
export interface TimetableSlot { blueprint_id?: string | null; teacher_id?: string | null; persona?: TeacherPersona | null; subject?: string }
export interface TeacherApi {
  nextBeat(req: NextBeatRequest): Promise<NextBeatResponse>;
  answerAndDraw(req: AnswerRequest): Promise<AnswerResponse>;
  blueprintGet(id: string): Promise<BlueprintRecord>;
  blueprintList?(filter?: Record<string, unknown>): Promise<BlueprintListRow[]>;
  beatLog?(entry: BeatLogEntry): Promise<unknown>;
  /** Optional: the Teacher ID / blueprint for the timetable slot that is on now. */
  timetableNow?(sectionId: string): Promise<TimetableSlot | null>;
}

const layoutNs = layout as unknown as Partial<LayoutApi>;

/** The layout engine, or stubs that throw "not ready". */
export function layoutApi(): LayoutApi {
  return {
    newLayoutState: layoutNs.newLayoutState ?? stubNewLayoutState,
    beatToSegment: layoutNs.beatToSegment ?? stubBeatToSegment,
  };
}
export const layoutReady = (): boolean => !!layoutNs.newLayoutState && !!layoutNs.beatToSegment;

/** The teacher brain's api methods (live `api` object), or stubs that throw "not ready". */
export function teacherApi(): TeacherApi {
  const a = api as unknown as Partial<TeacherApi>;
  return {
    nextBeat: a.nextBeat ? a.nextBeat.bind(api) : stubNextBeat,
    answerAndDraw: a.answerAndDraw ? a.answerAndDraw.bind(api) : stubAnswerAndDraw,
    blueprintGet: a.blueprintGet ? a.blueprintGet.bind(api) : stubBlueprintGet,
    blueprintList: a.blueprintList?.bind(api),
    beatLog: a.beatLog?.bind(api),
    timetableNow: a.timetableNow?.bind(api),
  };
}
export const brainReady = (): boolean => { const a = api as unknown as Partial<TeacherApi>; return !!a.nextBeat; };

export function unwrapBlueprint(rec: BlueprintRecord): Blueprint {
  return 'blueprint' in rec && rec.blueprint ? rec.blueprint : (rec as Blueprint);
}
