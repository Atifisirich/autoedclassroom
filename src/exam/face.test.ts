import { describe, expect, it } from 'vitest';
import { decideFacePresence, faceMonitorVerdict, runFaceCheck, type FaceDeps } from './face';

describe('face presence', () => {
  it('passes only when most samples show exactly one face', () => {
    expect(decideFacePresence([1, 1, 1, 1, 1])).toBe('pass');
    expect(decideFacePresence([1, 1, 1, 0, 0])).toBe('pass');
    expect(decideFacePresence([1, 0, 0, 0, 2])).toBe('fail');
    expect(decideFacePresence([2, 2, 2, 2, 2])).toBe('fail');
    expect(decideFacePresence([1, 1])).toBe('fail');
  });
  it('monitor needs a run, not one blink', () => {
    expect(faceMonitorVerdict([1, 1, 0, 1])).toBe('ok');
    expect(faceMonitorVerdict([1, 0, 0, 0])).toBe('face_absent');
    expect(faceMonitorVerdict([1, 1, 2, 1])).toBe('ok');
    expect(faceMonitorVerdict([1, 2, 2, 2])).toBe('multiple_faces');
  });
  it('runFaceCheck uses the detector, stops the camera, and keeps no images', async () => {
    let stopped = false; let n = 0;
    const deps: FaceDeps = {
      supported: () => true, now: () => 42, sleep: async () => undefined,
      detector: () => ({ name: 't', detect: async () => { n++; return [{ x: 0, y: 0, w: 1, h: 1 }]; } }),
      open: async () => ({ video: {} as HTMLVideoElement, stop: () => { stopped = true; } }),
    };
    const r = await runFaceCheck(5, 0, deps);
    expect(r).toEqual({ result: 'pass', samples: [1, 1, 1, 1, 1], at: 42 }); expect(n).toBe(5); expect(stopped).toBe(true);
  });
  it('reports unsupported when the browser has no detector or the camera is refused', async () => {
    const base = { sleep: async () => undefined, now: () => 1, detector: () => ({ name: 't', detect: async () => [] }), open: async () => { throw new Error('denied'); } };
    expect((await runFaceCheck(3, 0, { ...base, supported: () => false } as FaceDeps)).result).toBe('unsupported');
    expect((await runFaceCheck(3, 0, { ...base, supported: () => true } as FaceDeps)).result).toBe('unsupported');
  });
});
