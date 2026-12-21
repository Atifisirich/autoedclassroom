import { describe, expect, it } from 'vitest';
import { ServerClock, clockJumped } from './clock';

const fake = () => { const s = { m: 1000, w: 5_000_000 }; return { s, src: { mono: () => s.m, wall: () => s.w } }; };

describe('ServerClock', () => {
  it('counts from the server time and ignores a wrong device date', () => {
    const { s, src } = fake(); const c = new ServerClock(src);
    // device wall clock is 2 hours fast
    s.w = 9_000_000 + 7_200_000;
    c.sync(9_000_000, 1000, 1000); // instant reply
    s.m += 60_000; s.w += 60_000;
    expect(c.nowMs()).toBe(9_060_000);
    expect(c.skewMs()).toBe(7_200_000);
    expect(c.remainingMs(9_100_000)).toBe(40_000);
  });
  it('splits the round trip in half', () => {
    const { s, src } = fake(); const c = new ServerClock(src);
    s.m = 1400; c.sync(10_000, 1000, 1400); // 400 ms round trip
    expect(c.nowMs()).toBe(10_200);
  });
  it('reports drift between syncs and ignores a very slow reply', () => {
    const { s, src } = fake(); const c = new ServerClock(src);
    c.sync(10_000, s.m, s.m);
    s.m += 20_000;
    const r = c.sync(30_500, s.m, s.m); // we thought 30 000, server says 30 500
    expect(r.accepted).toBe(true); expect(r.driftMs).toBe(500);
    s.m += 1000;
    const slow = c.sync(1, s.m, s.m + 20_000);
    expect(slow.accepted).toBe(false);
    expect(c.nowMs()).toBe(31_500 + 0 * 1);
  });
  it('falls back to the device clock only before the first sync, and restores after a restart', () => {
    const { s, src } = fake(); const c = new ServerClock(src);
    expect(c.synced).toBe(false); expect(c.nowMs()).toBe(s.w);
    c.restore(77_000); s.m += 1000; expect(c.nowMs()).toBe(78_000);
  });
  it('never returns negative remaining time', () => {
    const { src } = fake(); const c = new ServerClock(src); c.sync(100, 1000, 1000);
    expect(c.remainingMs(50)).toBe(0);
  });
  it('detects a changed device clock', () => {
    expect(clockJumped({ wall: 1000, mono: 0 }, { wall: 2000 + 3_600_000, mono: 1000 })).toBe(3_600_000);
    expect(clockJumped({ wall: 1000, mono: 0 }, { wall: 2010, mono: 1000 })).toBeNull();
  });
});
