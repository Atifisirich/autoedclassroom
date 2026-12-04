// Pluggable "photoreal teacher" add-on. A provider turns the lesson's speech into a lip-synced video of a teacher.
// The 3D avatar is always the fallback: if the add-on is off, no provider is configured, or the provider fails,
// the 3D avatar is shown. No provider is wired up yet; `stubProvider` documents the shape and always declines.
export interface PhotorealSpeech { text: string; lang: 'en' | 'hi' | 'te'; /** audio already produced by the TTS provider, when the vendor lip-syncs from audio */ audio?: Blob | ArrayBuffer }

export interface PhotorealSession {
  /** Live video of the teacher. The player attaches this to a <video>. */
  stream: MediaStream;
  /** Ask the teacher to say something. Resolves when playback of that line has finished. */
  speak(line: PhotorealSpeech): Promise<void>;
  /** Mouth openness 0..1 from the lesson clock, for providers that animate from a viseme stream instead of audio. */
  setMouth?(open: number): void;
  /** Stop speaking immediately (mentor interrupts). */
  interrupt(): void;
  close(): void;
}

export interface PhotorealProvider {
  id: string;
  label: string;
  /** Cheap, no network: can this provider run on this device? */
  available(): boolean;
  /** Opens a session. Rejects when the vendor is unreachable or over its limit; the caller falls back to 3D. */
  open(opts: { persona: string; signal?: AbortSignal }): Promise<PhotorealSession>;
}

export const stubProvider: PhotorealProvider = {
  id: 'stub', label: 'Photoreal (not connected)',
  available: () => false,
  open: () => Promise.reject(new Error('No photoreal video provider is connected yet.')),
};

const registry = new Map<string, PhotorealProvider>([[stubProvider.id, stubProvider]]);
export function registerPhotorealProvider(p: PhotorealProvider) { registry.set(p.id, p); }
export function getPhotorealProvider(id?: string | null): PhotorealProvider { return (id && registry.get(id)) || stubProvider; }

export type AvatarMode = 'local3d' | 'photoreal';
export interface AvatarModeInput { photorealAddon?: boolean; providerChoice?: string | null; provider?: PhotorealProvider; failed?: boolean }

/** The photoreal avatar is selectable only when the paid add-on is enabled, and only used while a provider can run. */
export function resolveAvatarMode(i: AvatarModeInput): AvatarMode {
  if (!i.photorealAddon || i.providerChoice !== 'photoreal') return 'local3d';
  if (i.failed || !i.provider || i.provider.id === 'stub' || !i.provider.available()) return 'local3d';
  return 'photoreal';
}

/** Which modes the settings screen may offer. */
export const selectableAvatarModes = (photorealAddon: boolean): AvatarMode[] => (photorealAddon ? ['local3d', 'photoreal'] : ['local3d']);
