// Face-presence check for the exam, on the device, using the existing camera module (src/camera).
// Only a pass/fail and a timestamp ever leave the device. Frames are analysed and thrown away; images are never stored here.
import { cameraSupported, createDetector, openCamera } from '../camera/detector';

export type FaceResult = 'pass' | 'fail' | 'unsupported';
export interface IdentityResult { result: FaceResult; samples: number[]; at: number }

/** Passes when most samples see exactly one face. */
export function decideFacePresence(counts: number[], minShare = 0.6): FaceResult {
  const c = counts.filter((n) => Number.isFinite(n) && n >= 0);
  if (c.length < 3) return 'fail';
  const ok = c.filter((n) => n === 1).length;
  return ok / c.length >= minShare ? 'pass' : 'fail';
}

/** During the exam: look at the last few samples. Needs a run, so one blink or one head-turn raises nothing. */
export function faceMonitorVerdict(history: number[]): 'ok' | 'face_absent' | 'multiple_faces' {
  const w = history.slice(-4);
  if (w.length >= 3 && w.filter((n) => n === 0).length >= 3) return 'face_absent';
  const l3 = history.slice(-3);
  if (l3.length >= 3 && l3.filter((n) => n >= 2).length >= 2) return 'multiple_faces';
  return 'ok';
}

export interface FaceDeps { open: typeof openCamera; detector: typeof createDetector; supported: () => boolean; sleep: (ms: number) => Promise<void>; now: () => number }
const realDeps: FaceDeps = { open: openCamera, detector: createDetector, supported: cameraSupported, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now() };

export async function runFaceCheck(samples = 5, gapMs = 600, deps: FaceDeps = realDeps): Promise<IdentityResult> {
  const at = deps.now();
  const det = deps.supported() ? deps.detector() : null;
  if (!det) return { result: 'unsupported', samples: [], at };
  let cam: Awaited<ReturnType<typeof openCamera>> | null = null;
  try {
    cam = await deps.open();
    const counts: number[] = [];
    for (let i = 0; i < samples; i++) { counts.push((await det.detect(cam.video)).length); if (i < samples - 1) await deps.sleep(gapMs); }
    return { result: decideFacePresence(counts), samples: counts, at };
  } catch {
    return { result: 'unsupported', samples: [], at };
  } finally { cam?.stop(); }
}

/** Light background watcher: one sample every `everyMs` while the exam runs. Returns a stop function. */
export function startFaceMonitor(onVerdict: (v: 'face_absent' | 'multiple_faces', faces: number[]) => void, everyMs = 30_000, deps: FaceDeps = realDeps): () => void {
  const det = deps.supported() ? deps.detector() : null;
  if (!det) return () => undefined;
  let stopped = false; let cam: Awaited<ReturnType<typeof openCamera>> | null = null; const hist: number[] = []; let lastFlag = 0;
  void (async () => { try { cam = await deps.open(); } catch { /* camera unavailable: no monitoring */ } })();
  const id = setInterval(async () => {
    if (stopped || !cam) return;
    try {
      hist.push((await det.detect(cam.video)).length); if (hist.length > 12) hist.shift();
      const v = faceMonitorVerdict(hist);
      if (v !== 'ok' && deps.now() - lastFlag > everyMs * 3) { lastFlag = deps.now(); onVerdict(v, [...hist]); }
    } catch { /* one bad frame */ }
  }, everyMs);
  return () => { stopped = true; clearInterval(id); cam?.stop(); cam = null; };
}
