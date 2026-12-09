// Student mirror for Teacher ID mode. The board has no lesson script that tablets could hold, so the board forwards what it
// draws: live commands one by one (they animate on the tablet too), and replays / late joins as instant batches.
import { BoardEngine } from '../board/engine';
import type { BoardCommandInput } from '../shared/types';
import type { LiveMsg } from './channel';

/** A BoardEngine that remembers every command since the last reset and tells a listener about each one. */
export class MirrorEngine extends BoardEngine {
  /** Everything drawn since the last reset (enough to rebuild the board on a tablet that joins late). */
  readonly log: BoardCommandInput[] = [];
  onApply: ((cmd: BoardCommandInput, instant: boolean) => void) | null = null;
  onReset: (() => void) | null = null;

  override apply(input: BoardCommandInput, opts: { instant?: boolean } = {}): void {
    super.apply(input, opts);            // throws for an invalid command: then nothing is logged or forwarded
    this.log.push(input);
    try { this.onApply?.(input, !!opts.instant); } catch { /* a mirror problem must never stop the board */ }
  }
  override reset(): void {
    super.reset();
    this.log.length = 0;
    try { this.onReset?.(); } catch { /* ignore */ }
  }
}

export const MIRROR_CHUNK = 40;
export interface MirrorSender { syncAll(): void; flush(): void; dispose(): void }

/** Connects a MirrorEngine to the class channel. */
export function createMirrorSender(engine: MirrorEngine, send: (m: LiveMsg) => void, opts: { chunk?: number } = {}): MirrorSender {
  const chunk = opts.chunk ?? MIRROR_CHUNK;
  let buffer: BoardCommandInput[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const sendBatches = (cmds: BoardCommandInput[]) => { for (let i = 0; i < cmds.length; i += chunk) send({ t: 'cmds', cmds: cmds.slice(i, i + chunk) }); };
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!buffer.length) return;
    const out = buffer; buffer = [];
    sendBatches(out);
  };
  engine.onApply = (cmd, instant) => {
    if (instant) { buffer.push(cmd); if (!timer) timer = setTimeout(flush, 0); return; }
    flush();
    send({ t: 'cmd', cmd });
  };
  engine.onReset = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    buffer = [];
    send({ t: 'board.reset' });
  };
  return {
    /** Late joiner / reconnect: the whole board as it is now. */
    syncAll() { flush(); send({ t: 'board.reset' }); sendBatches([...engine.log]); },
    flush,
    dispose() { flush(); engine.onApply = null; engine.onReset = null; },
  };
}

/** Trailing-edge limiter: 40 tablets asking to sync at once cost one answer. */
export function onceEvery(ms: number, fn: () => void): () => void {
  let last = -Infinity, timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(); return; }
    if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); fn(); }, ms - (now - last));
  };
}
