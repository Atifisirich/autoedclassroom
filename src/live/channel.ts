// Realtime protocol between the classroom board, the mentor's phone and student devices.
// One private Supabase Realtime channel per section: `cls:<section_id>` (membership enforced in Postgres).
// Messages are tiny: devices hold the lesson script themselves and only exchange cursors and signals.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { BoardCommandInput, Question } from '../shared/types';
import type { Cursor } from '../lib/api';
import type { Lang, Move } from '../shared/teaching/types';

export type MentorAction = 'play' | 'pause' | 'repeat' | 'skip' | 'back' | 'simpler' | 'harder' | 'lang' | 'goto' | 'takeover' | 'release' | 'poll_close' | 'cold_call' | 'end'
  // Teacher ID runtime (one tap each on the facilitator's phone)
  | 'slower' | 'faster' | 'another_way' | 'recap' | 'quiet' | 'facilitator_script' | 'answer_question' | 'dismiss_question' | 'praise';

/** A private card for ONE child (Teacher ID mode). Devices show only cards addressed to their own student id. */
export type PersonalCardKind = 'easier' | 'extension' | 'hint' | 'praise';
export interface PersonalCard { kind: PersonalCardKind; text: string }
/** What the board tells the facilitator's phone about the Teacher ID (tiny, sent on every change). */
export interface TeacherStateMsg {
  status: 'starting' | 'playing' | 'paused' | 'thinking' | 'check' | 'think' | 'finished' | 'stopped';
  beatIndex: number; seedIndex: number; seedTotal: number; move: Move | null; pace: number; lang: Lang;
  offline: boolean; quiet: boolean; persona: string; caption: string; cost_inr: number; fallbacks: number;
}
export type LiveMsg =
  | { t: 'cursor'; session: string; script: string | null; cursor: Cursor; segId?: string }          // board → all (every segment change + every ~2s)
  | { t: 'ctl'; action: MentorAction; value?: any }                                                    // mentor → board
  | { t: 'poll'; poll_id: string; kind: string; question: Question }                                   // board → students
  | { t: 'poll_close'; poll_id: string; answer: string | null; counts: Record<string, number> }        // board → students
  | { t: 'answered'; poll_id: string }                                                                 // student → board (refresh tally)
  | { t: 'lost' }                                                                                      // student → board, anonymous
  | { t: 'hand'; up: boolean }                                                                         // student → board/mentor
  | { t: 'cmd'; cmd: BoardCommandInput }                                                               // board/mentor → all: ad-hoc board command (doubt answer, stylus stroke)
  | { t: 'say'; text: string; lang: string }                                                           // board → all: ad-hoc spoken line (doubt answer)
  | { t: 'call'; name: string }                                                                        // board → all: cold call
  // ── Teacher ID runtime ──
  | { t: 'beat.start'; id: string; move: Move; caption: string; index?: number }                       // board → all: a new ~30 s teaching beat begins
  | { t: 'card.personal'; to: string; card: PersonalCard }                                             // board → ONE student (`to` = student_id); other devices ignore it
  | { t: 'question.ask'; id: string; text: string; lang: Lang; student_id?: string; first_name?: string } // student → class: "Ask my teacher"
  | { t: 'question.done'; id: string; ok?: boolean }                                                               // board → all: that question has been answered / dismissed
  | { t: 'callon'; first_name: string; student_id?: string }                                           // board → all: cold call by first name (no leaderboard)
  | { t: 'teacher.state'; state: TeacherStateMsg }                                                     // board → mentor remote
  | { t: 'board.reset' }                                                                               // board → students: clear the mirrored board
  | { t: 'cmds'; cmds: BoardCommandInput[] }                                                           // board → students: a batch drawn instantly (replay / late join)
  | { t: 'sync' }                                                                                      // student → board: "send me the board as it is now"
  | { t: 'status'; status: 'live' | 'paused' | 'ended'; session: string };                             // board → all

export interface LiveChannel { send(msg: LiveMsg): void; close(): void; ready: Promise<void>; raw: RealtimeChannel }

export function joinClass(sectionId: string, onMsg: (msg: LiveMsg) => void): LiveChannel {
  const ch = supabase.channel(`cls:${sectionId}`, { config: { private: true, broadcast: { self: false, ack: false } } });
  ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload as LiveMsg));
  const ready = new Promise<void>((resolve) => {
    supabase.realtime.setAuth().finally(() => {
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') resolve(); });
    });
    setTimeout(resolve, 4000); // offline: never block the class on the network
  });
  return {
    raw: ch, ready,
    send: (msg) => { void ch.send({ type: 'broadcast', event: 'm', payload: msg }).catch(() => undefined); },
    close: () => { void supabase.removeChannel(ch); },
  };
}
