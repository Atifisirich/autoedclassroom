// Realtime protocol between the classroom board, the mentor's phone and student devices.
// One private Supabase Realtime channel per section: `cls:<section_id>` (membership enforced in Postgres).
// Messages are tiny: devices hold the lesson script themselves and only exchange cursors and signals.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { BoardCommandInput, Question } from '../shared/types';
import type { Cursor } from '../lib/api';

export type MentorAction = 'play' | 'pause' | 'repeat' | 'skip' | 'back' | 'simpler' | 'harder' | 'lang' | 'goto' | 'takeover' | 'release' | 'poll_close' | 'cold_call' | 'end';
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
