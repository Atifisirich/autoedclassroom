// One place that turns environment keys + a school's provider settings into concrete providers.
// Nothing here is required: with no keys every entry is null / 'local' and the app runs on its built-in logic.
import type { LLMProvider, OCRProvider, TTSProvider } from '../types.ts';
import { AnthropicProvider, GeminiProvider, NoProvider, routeModel, type FetchLike, type LLMKeys, type LLMTask, type ModelRoute } from './llm.ts';
import { SarvamTTS, type PlayFn } from './tts.ts';
import { VisionOCR } from './ocr.ts';

export * from './llm.ts';
export * from './tts.ts';
export * from './ocr.ts';
export * from './whatsapp.ts';

export type ProviderEnv = Record<string, string | undefined | null>;
export interface ProviderSettings { llm?: string; tts?: string; stt?: string; ocr?: string; avatar?: string; [k: string]: string | undefined }
export interface PickedProviders {
  /** Which vendor keys are present (never the keys themselves). */
  available: { gemini: boolean; anthropic: boolean; sarvam: boolean };
  /** The route a task would take: provider 'local' means the built-in rules. */
  route(task: LLMTask): ModelRoute;
  /** A cloud model for the task, or null → use the local logic (generateLessonTemplate, answerFromScript, gradeAll, tidyNote). */
  llm(task: LLMTask): LLMProvider | null;
  /** Sarvam voice when chosen and a key exists; null → the device voice. */
  tts: TTSProvider | null;
  /** Handwriting reading through a vision model; null → not available (type the working / teacher marks the photo). */
  ocr: OCRProvider | null;
  /** Plain names for the cost and settings screens. */
  names: { llm: string; tts: string; stt: string; ocr: string; avatar: string };
}

const pick = (env: ProviderEnv, ...names: string[]): string => { for (const n of names) { const v = env?.[n]; if (typeof v === 'string' && v.trim()) return v.trim(); } return ''; };

export function pickProviders(env: ProviderEnv, settingsProviders?: ProviderSettings | null, opts: { fetch?: FetchLike; play?: PlayFn } = {}): PickedProviders {
  const s = settingsProviders ?? {};
  const keys: LLMKeys = { gemini: pick(env, 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'), anthropic: pick(env, 'ANTHROPIC_API_KEY') };
  const sarvamKey = pick(env, 'SARVAM_API_KEY');
  const prefer = s.llm ?? 'auto';
  const route = (task: LLMTask) => routeModel(task, keys, prefer);
  const cache = new Map<string, LLMProvider>();
  const llm = (task: LLMTask): LLMProvider | null => {
    const r = route(task);
    if (r.provider === 'local') return null;
    const id = `${r.provider}:${r.model}`;
    if (!cache.has(id)) {
      try { cache.set(id, r.provider === 'gemini' ? new GeminiProvider(keys.gemini!, { tier: r.tier, fetch: opts.fetch }) : new AnthropicProvider(keys.anthropic!, { tier: r.tier, fetch: opts.fetch })); }
      catch (e) { if (e instanceof NoProvider) return null; throw e; }
    }
    return cache.get(id)!;
  };
  const tts = s.tts === 'sarvam' && sarvamKey ? new SarvamTTS(sarvamKey, { fetch: opts.fetch, play: opts.play }) : null;
  const ocrLlm = s.ocr === 'local' ? null : llm('ocr');
  const ocr = ocrLlm ? new VisionOCR(ocrLlm) : null;
  const tutor = route('tutor');
  return {
    available: { gemini: !!keys.gemini, anthropic: !!keys.anthropic, sarvam: !!sarvamKey },
    route, llm, tts, ocr,
    names: { llm: tutor.provider, tts: tts ? 'sarvam' : 'browser', stt: 'browser', ocr: ocr ? ocr.name : 'none', avatar: s.avatar === 'photoreal' ? 'photoreal' : 'local3d' },
  };
}
