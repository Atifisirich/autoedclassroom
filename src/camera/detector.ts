// On-device face detection using the browser's FaceDetector (Shape Detection API) when the panel has it.
// Frames are drawn to a small private canvas, analysed and thrown away. Nothing is uploaded or stored.
import type { Face } from './logic';

export interface Detector { name: string; detect(video: HTMLVideoElement): Promise<Face[]> }

export function detectorSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).FaceDetector === 'function';
}
export function cameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** Returns null when this browser cannot detect faces; the caller then offers a typed head-count instead. */
export function createDetector(): Detector | null {
  if (!detectorSupported()) return null;
  let det: any;
  try { det = new (window as any).FaceDetector({ fastMode: true, maxDetectedFaces: 60 }); } catch { return null; }
  return {
    name: 'browser',
    async detect(video) {
      const W = video.videoWidth, H = video.videoHeight;
      if (!W || !H) return [];
      const found: any[] = await det.detect(video);
      const pt = (p: any): [number, number] => [p.x / W, p.y / H];
      return found.map((f) => {
        const b = f.boundingBox;
        const lm: any[] = f.landmarks ?? [];
        const loc = (t: string) => lm.filter((l) => l.type === t).map((l) => l.locations?.[0]).filter(Boolean);
        const eyes = loc('eye').map(pt);
        const nose = loc('nose')[0];
        const mouth = loc('mouth')[0];
        return { x: b.x / W, y: b.y / H, w: b.width / W, h: b.height / H, eyes: eyes.length >= 2 ? eyes : undefined, nose: nose ? pt(nose) : null, mouth: mouth ? pt(mouth) : null };
      });
    },
  };
}

export interface CameraHandle { video: HTMLVideoElement; stop(): void }

/** Opens the camera. The video element is never attached to the page, so nothing is shown or recorded. */
export async function openCamera(): Promise<CameraHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' }, audio: false });
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();
  let stopped = false;
  return {
    video,
    stop() {
      if (stopped) return; stopped = true;
      stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* already stopped */ } });
      video.srcObject = null;
    },
  };
}
