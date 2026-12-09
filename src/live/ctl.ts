// Maps the facilitator's one-tap commands (from the phone remote or the board's own buttons) onto the BeatRunner.
// Actions that need the screen (quiet banner, praise, cold call, pen, poll, end) are left to the board component.
import type { Lang } from '../shared/teaching/types';
import type { BeatRunner } from './beatRunner';
import type { MentorAction } from './channel';

export type CtlResult = 'done' | 'ui' | 'unsupported';
export const asLang = (v: unknown): Lang => (v === 'hi' || v === 'te' ? v : 'en');

export function dispatchCtl(runner: Pick<BeatRunner, 'resume' | 'pause' | 'repeat' | 'skip' | 'explainAnotherWay' | 'skipToRecap' | 'slower' | 'faster' | 'setLang' | 'stop' | 'skipWait'>, action: MentorAction, value?: unknown): CtlResult {
  switch (action) {
    case 'play': runner.resume(); return 'done';
    case 'pause': runner.pause(); return 'done';
    case 'repeat': case 'back': runner.repeat(); return 'done';          // there is no "previous beat": the current one is said again
    case 'skip': runner.skip(); return 'done';
    case 'simpler': case 'another_way': runner.explainAnotherWay(); return 'done';
    case 'slower': runner.slower(); return 'done';
    case 'faster': runner.faster(); return 'done';
    case 'lang': runner.setLang(asLang(value)); return 'done';
    case 'recap': runner.skipToRecap(); return 'done';
    case 'facilitator_script': runner.stop(); return 'ui';
    case 'poll_close': runner.skipWait(); return 'ui';
    case 'harder': case 'goto': return 'unsupported';                        // script-mode only
    default: return 'ui';
  }
}
