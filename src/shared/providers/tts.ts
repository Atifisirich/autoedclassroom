// Sarvam text-to-speech adapter (natural Indian-language voices; paid, needs SARVAM_API_KEY).
// The free default is the device voice (src/speech, owner B) — this adapter is only used when a school picks Sarvam.
// `synthesize` is pure (fetch → base64 WAV). `speak` needs a `play` function for sound (the browser passes one);
// without it, it keeps silent time with the audio's length so word timing still works (tests, server).
// Pure TypeScript — no DOM.
import { words, type SpeakHandle, type SpeakOptions, type TTSProvider } from '../types.ts';
import { NoProvider, ProviderError, type FetchLike } from './llm.ts';

export const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
/** ₹ per 10,000 characters. EDIT HERE if the plan changes. */
export const SARVAM_INR_PER_10K_CHARS = 20;
export const SARVAM_MAX_CHARS = 900; // per request; longer text is split at sentence ends
const LANG_CODE: Record<SpeakOptions['lang'], string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };

export function ttsCostInr(chars: number): number { return Math.round(((chars * SARVAM_INR_PER_10K_CHARS) / 10000) * 10000) / 10000; }

/** Splits text into pieces no longer than `max` characters, at sentence ends where possible. */
export function chunkText(text: string, max = SARVAM_MAX_CHARS): string[] {
  const out: string[] = []; let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const sentence of String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?।])\s+/)) {
    if (!sentence) continue;
    if ((cur + ' ' + sentence).trim().length <= max) { cur = (cur + ' ' + sentence).trim(); continue; }
    push();
    if (sentence.length <= max) { cur = sentence; continue; }
    for (const w of sentence.split(' ')) { if ((cur + ' ' + w).trim().length > max) push(); cur = (cur + ' ' + w).trim(); }
  }
  push();
  return out;
}
/** Length of a base64 WAV in seconds (from its header); null when it cannot be read. */
export function wavSeconds(base64: string): number | null {
  try {
    const head = atob(base64.slice(0, 64));
    if (head.slice(0, 4) !== 'RIFF' || head.slice(8, 12) !== 'WAVE') return null;
    const u32 = (o: number) => head.charCodeAt(o) | (head.charCodeAt(o + 1) << 8) | (head.charCodeAt(o + 2) << 16) | (head.charCodeAt(o + 3) << 24);
    const byteRate = u32(28) >>> 0;
    const bytes = Math.floor((base64.replace(/=+$/, '').length * 3) / 4) - 44;
    return byteRate > 0 && bytes > 0 ? bytes / byteRate : null;
  } catch { return null; }
}

export interface Synthesis { audios: string[]; mime: 'audio/wav'; chars: number; costInr: number }
/** Plays one base64 WAV; resolves when it ends. `onProgress` reports 0..1 through the clip. */
export type PlayFn = (wavBase64: string, hooks: { rate: number; onProgress(fraction: number): void; onMouth?(open: number): void }) => { done: Promise<void>; cancel(): void; pause(): void; resume(): void };
export interface SarvamOptions { fetch?: FetchLike; play?: PlayFn; speaker?: string; model?: string; url?: string; onUsage?: (u: { chars: number; costInr: number }) => void }

export class SarvamTTS implements TTSProvider {
  readonly name = 'sarvam';
  private key: string; private opts: SarvamOptions;
  constructor(apiKey: string, opts: SarvamOptions = {}) {
    if (!apiKey || !apiKey.trim()) throw new NoProvider('The Sarvam voice key is not set up. The device voice is being used instead.');
    this.key = apiKey.trim(); this.opts = opts;
  }
  /** Text → base64 WAV clips (one per chunk), with the character count and cost. */
  async synthesize(text: string, o: { lang: SpeakOptions['lang']; rate?: number; voice?: string }): Promise<Synthesis> {
    const fetcher: FetchLike = this.opts.fetch ?? ((input, init) => (globalThis as any).fetch(input, init));
    const chunks = chunkText(text); const audios: string[] = []; let chars = 0;
    for (const chunk of chunks) {
      const body = {
        text: chunk, target_language_code: LANG_CODE[o.lang] ?? 'en-IN', model: this.opts.model ?? 'bulbul:v2',
        ...(o.voice ?? this.opts.speaker ? { speaker: o.voice ?? this.opts.speaker } : {}),
        pace: Math.max(0.5, Math.min(2, o.rate ?? 1)),
      };
      let res: Awaited<ReturnType<FetchLike>>;
      try { res = await fetcher(this.opts.url ?? SARVAM_TTS_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'api-subscription-key': this.key }, body: JSON.stringify(body) }); }
      catch { throw new ProviderError(this.name, 0, 'the voice service could not be reached'); }
      const raw = await res.text();
      let data: any = null; try { data = JSON.parse(raw); } catch { /* handled below */ }
      if (!res.ok) throw new ProviderError(this.name, res.status, String(data?.error?.message ?? data?.message ?? `request failed (${res.status})`).slice(0, 300));
      const audio = Array.isArray(data?.audios) ? data.audios.filter((a: unknown) => typeof a === 'string' && a).join('') && data.audios : null;
      if (!audio) throw new ProviderError(this.name, res.status, 'no audio was returned');
      audios.push(...audio.filter((a: unknown) => typeof a === 'string' && a));
      chars += chunk.length;
    }
    const cost = ttsCostInr(chars);
    this.opts.onUsage?.({ chars, costInr: cost });
    return { audios, mime: 'audio/wav', chars, costInr: cost };
  }
  speak(text: string, opts: SpeakOptions): SpeakHandle {
    let cancelled = false, paused = false;
    let current: ReturnType<PlayFn> | null = null;
    let wake: (() => void) | null = null;
    const chunks = chunkText(text);
    const counts = chunks.map((c) => words(c).length);
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const done = (async () => {
      const { audios } = await this.synthesize(text, opts);
      let base = 0;
      for (let i = 0; i < audios.length && !cancelled; i++) {
        const n = counts[i] ?? 0; let last = -1;
        const onProgress = (f: number) => { const w = Math.min(n - 1, Math.floor(f * n)); if (w > last && n > 0) { for (let k = last + 1; k <= w; k++) opts.onWord?.(base + k); last = w; } };
        if (this.opts.play) {
          current = this.opts.play(audios[i], { rate: 1, onProgress, onMouth: opts.onMouth });
          await current.done; current = null;
        } else {
          // no player: keep time silently for the length of the clip
          const total = (wavSeconds(audios[i]) ?? n / 2.5) * 1000; const tick = 50; let t = 0;
          while (t < total && !cancelled) {
            if (paused) { await new Promise<void>((r) => { wake = r; }); continue; }
            onProgress(t / total); opts.onMouth?.(0.3 + 0.5 * Math.abs(Math.sin(t / 90)));
            await sleep(tick); t += tick;
          }
          if (!cancelled) onProgress(1);
        }
        base += n;
      }
      opts.onMouth?.(0);
    })();
    return {
      done,
      cancel: () => { cancelled = true; current?.cancel(); wake?.(); },
      pause: () => { paused = true; current?.pause(); },
      resume: () => { paused = false; current?.resume(); const w = wake; wake = null; w?.(); },
    };
  }
}
