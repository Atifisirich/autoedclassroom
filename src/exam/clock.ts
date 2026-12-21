// Server-anchored exam clock. The tablet's date is never trusted: we ask the server what time it is, remember how much of
// the device's steady (monotonic) clock has passed since, and count from there. Re-anchored on every heartbeat.
export interface ClockSource { mono(): number; wall(): number }
export const realClock: ClockSource = {
  mono: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  wall: () => Date.now(),
};

export interface SyncResult { accepted: boolean; rttMs: number; /** how far our previous estimate was from the server (positive = we were behind) */ driftMs: number }

export class ServerClock {
  private serverAtSync: number | null = null;
  private monoAtSync = 0;
  private bestRtt = Infinity;
  constructor(private src: ClockSource = realClock) {}

  get synced() { return this.serverAtSync !== null; }
  /** Server time (epoch ms), best estimate. Falls back to the device clock only before the first sync. */
  nowMs(): number { return this.serverAtSync === null ? this.src.wall() : this.serverAtSync + (this.src.mono() - this.monoAtSync); }

  /** t0 / t1 = monotonic time just before / after the request; `serverMs` = the server's answer. Slow replies are ignored once synced. */
  sync(serverMs: number, t0: number, t1: number): SyncResult {
    const rtt = Math.max(0, t1 - t0);
    if (!Number.isFinite(serverMs)) return { accepted: false, rttMs: rtt, driftMs: 0 };
    if (this.serverAtSync !== null && rtt > Math.max(3000, this.bestRtt * 4)) return { accepted: false, rttMs: rtt, driftMs: 0 };
    const estimate = serverMs + rtt / 2;
    const drift = this.serverAtSync === null ? 0 : estimate - this.nowMs_at(t1);
    this.serverAtSync = estimate; this.monoAtSync = t1; this.bestRtt = Math.min(this.bestRtt, rtt);
    return { accepted: true, rttMs: rtt, driftMs: drift };
  }
  private nowMs_at(mono: number) { return (this.serverAtSync as number) + (mono - this.monoAtSync); }

  /** After a restart (no steady clock history): resume from a saved server-time estimate, never going backwards. */
  restore(serverMsEstimate: number) { this.serverAtSync = serverMsEstimate; this.monoAtSync = this.src.mono(); this.bestRtt = Infinity; }

  /** device wall clock minus server time; large values mean the tablet's date is wrong (or was changed). */
  skewMs(): number | null { return this.serverAtSync === null ? null : this.src.wall() - this.nowMs(); }
  remainingMs(deadlineMs: number): number { return Math.max(0, deadlineMs - this.nowMs()); }
}

export const SKEW_WARN_MS = 5 * 60_000;
/** Detects the device clock being changed mid-exam: wall time moved differently from the steady clock. */
export function clockJumped(prev: { wall: number; mono: number }, cur: { wall: number; mono: number }, toleranceMs = 30_000): number | null {
  const d = (cur.wall - prev.wall) - (cur.mono - prev.mono);
  return Math.abs(d) > toleranceMs ? d : null;
}
