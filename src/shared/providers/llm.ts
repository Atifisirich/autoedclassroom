// Cloud language models behind the LLMProvider interface. Vendors are swappable by config; with no keys the app
// uses the built-in local logic (see routeModel → 'local'). Plain fetch only, so this runs in the browser, in
// tests and in the Supabase edge function (Deno) without any vendor package.
// Keys belong on the server (edge function secrets) — never ship them to a student device.
import type { LLMProvider } from '../types.ts';

export type LLMRequest = Parameters<LLMProvider['complete']>[0];
export type LLMResponse = Awaited<ReturnType<LLMProvider['complete']>>;
export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
export type Tier = 'fast' | 'strong';
export type Vendor = 'gemini' | 'anthropic';

/** Thrown when a cloud model is asked for but no key is configured. Callers fall back to the local logic. */
export class NoProvider extends Error {
  constructor(message = 'No AI provider key is set up. The built-in engine is being used instead.') { super(message); this.name = 'NoProvider'; }
}
export class ProviderError extends Error {
  status: number; provider: string;
  constructor(provider: string, status: number, message: string) { super(`${provider}: ${message}`); this.name = 'ProviderError'; this.status = status; this.provider = provider; }
}

// ───────────────────────── prices (editable) ─────────────────────────
export const USD_TO_INR = 88;
/** US dollars per 1 million tokens. EDIT HERE when a vendor changes its prices or a model is swapped. */
export const PRICE_TABLE: Record<string, { inputUsdPerM: number; outputUsdPerM: number }> = {
  // Gemini ids are pinned (not the "-latest" aliases: those moved to a slow, often overloaded model and hung for minutes).
  // Prices below are estimates — check ai.google.dev/pricing and edit when it matters.
  'gemini-3.5-flash-lite': { inputUsdPerM: 0.1, outputUsdPerM: 0.4 },
  'gemini-3.5-flash': { inputUsdPerM: 0.3, outputUsdPerM: 2.5 },
  'gemini-flash-lite-latest': { inputUsdPerM: 0.1, outputUsdPerM: 0.4 },
  'gemini-flash-latest': { inputUsdPerM: 0.3, outputUsdPerM: 2.5 },
  'claude-haiku-5-5': { inputUsdPerM: 0.1, outputUsdPerM: 0.5 },
  'claude-sonnet-5-5': { inputUsdPerM: 2, outputUsdPerM: 10 },
};
export const MODELS: Record<Vendor, Record<Tier, string>> = {
  gemini: { fast: 'gemini-3.5-flash-lite', strong: 'gemini-3.5-flash' },
  anthropic: { fast: 'claude-haiku-5-5', strong: 'claude-sonnet-5-5' },
};
/** Cost in rupees (rounded to 4 decimals). Unknown model → 0, so a missing price never blocks a class. */
export function costInr(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICE_TABLE[model];
  if (!p) return 0;
  const usd = (inputTokens * p.inputUsdPerM + outputTokens * p.outputUsdPerM) / 1_000_000;
  return Math.round(usd * USD_TO_INR * 10000) / 10000;
}

// ───────────────────────── routing ─────────────────────────
export type LLMTask = 'lesson' | 'tutor' | 'grade' | 'ocr' | 'tidy' | 'digest';
export interface LLMKeys { gemini?: string | null; anthropic?: string | null }
export interface ModelRoute { provider: Vendor | 'local'; tier: Tier; model: string }
const TASK_TIER: Record<LLMTask, Tier> = { lesson: 'strong', grade: 'strong', tutor: 'fast', ocr: 'fast', tidy: 'fast', digest: 'fast' };
const TASK_ORDER: Record<LLMTask, Vendor[]> = {
  lesson: ['anthropic', 'gemini'], grade: ['anthropic', 'gemini'],
  tutor: ['gemini', 'anthropic'], ocr: ['gemini', 'anthropic'], tidy: ['gemini', 'anthropic'], digest: ['gemini', 'anthropic'],
};
/**
 * Which model does a task use? Long, careful work (lesson drafting, long-answer marking) goes to the strong model;
 * quick classroom work (doubts, handwriting, notes) to the fast one. No key → 'local' (built-in rules, no cost).
 * `prefer` is the school's setting: 'auto' | 'local' | 'gemini' | 'anthropic'.
 */
export function routeModel(task: LLMTask, keys: LLMKeys, prefer: string = 'auto'): ModelRoute {
  const tier = TASK_TIER[task] ?? 'fast';
  const has = (v: Vendor) => typeof keys?.[v] === 'string' && keys[v]!.trim().length > 0;
  const local: ModelRoute = { provider: 'local', tier, model: 'local-rules-v1' };
  if (prefer === 'local') return local;
  const order = prefer === 'gemini' || prefer === 'anthropic' ? [prefer as Vendor, ...TASK_ORDER[task].filter((v) => v !== prefer)] : TASK_ORDER[task] ?? ['gemini', 'anthropic'];
  for (const v of order) if (has(v)) return { provider: v, tier, model: MODELS[v][tier] };
  return local;
}

// ───────────────────────── helpers ─────────────────────────
/** "data:image/png;base64,AAAA" or bare base64 → { mime, data }. */
export function splitDataUrl(image: string): { mime: string; data: string } {
  const m = /^data:([^;,]+)?(?:;[^,]*)?,(.*)$/s.exec(image.trim());
  if (m) return { mime: m[1] || 'image/png', data: m[2].replace(/\s+/g, '') };
  const data = image.replace(/\s+/g, '');
  const mime = data.startsWith('/9j/') ? 'image/jpeg' : data.startsWith('UklGR') ? 'image/webp' : 'image/png';
  return { mime, data };
}
const JSON_NOTE = 'Reply with one valid JSON value only — no markdown, no code fences, no text before or after it.';
function defaultFetch(): FetchLike {
  const f = (globalThis as any).fetch;
  if (typeof f !== 'function') throw new NoProvider('This device cannot reach the AI service (no network function available).');
  return (input, init) => f(input, init);
}
async function postJson(provider: string, fetcher: FetchLike, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<any> {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Awaited<ReturnType<FetchLike>>;
      try { res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), ...(ctl ? { signal: ctl.signal } : {}) }); }
      catch (e) { lastErr = new ProviderError(provider, 0, e instanceof Error && e.name === 'AbortError' ? 'the request timed out' : 'the service could not be reached'); break; }
      const text = await res.text();
      if (res.ok) { try { return JSON.parse(text); } catch { throw new ProviderError(provider, res.status, 'the reply could not be read'); } }
      let message = `request failed (${res.status})`;
      try { const j = JSON.parse(text); message = String(j?.error?.message ?? j?.message ?? message).slice(0, 300); } catch { /* keep the generic message */ }
      lastErr = new ProviderError(provider, res.status, message);
      if (!(res.status === 429 || res.status >= 500) || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 800));
    }
    throw lastErr;
  } finally { if (timer) clearTimeout(timer); }
}
export interface LLMOptions { tier?: Tier; model?: string; fetch?: FetchLike; timeoutMs?: number; baseUrl?: string }

// ───────────────────────── Google Gemini ─────────────────────────
export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini';
  readonly model: string;
  private key: string; private fetcher: FetchLike | null; private timeoutMs: number; private baseUrl: string;
  constructor(apiKey: string, opts: LLMOptions = {}) {
    if (!apiKey || !apiKey.trim()) throw new NoProvider('The Google Gemini key is not set up.');
    this.key = apiKey.trim(); this.model = opts.model ?? MODELS.gemini[opts.tier ?? 'fast'];
    this.fetcher = opts.fetch ?? null; this.timeoutMs = opts.timeoutMs ?? ((opts.tier ?? 'fast') === 'strong' ? 90_000 : 45_000);
    this.baseUrl = (opts.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  }
  async complete(req: LLMRequest): Promise<LLMResponse> {
    const parts: unknown[] = (req.images ?? []).map((img) => { const { mime, data } = splitDataUrl(img); return { inlineData: { mimeType: mime, data } }; });
    parts.push({ text: req.prompt });
    const body = {
      ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: req.maxTokens ?? 8192,
        ...(req.json ? { responseMimeType: 'application/json' } : {}),
        // Keep "thinking" short so a reply never takes minutes: Gemini 3.x takes a level, older models a token budget.
        thinkingConfig: /gemini-3/.test(this.model) ? { thinkingLevel: 'low' } : { thinkingBudget: 512 },
      },
    };
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    let data: any;
    try { data = await postJson(this.name, this.fetcher ?? defaultFetch(), url, { 'x-goog-api-key': this.key }, body, this.timeoutMs); }
    catch (e) {
      // A model that rejects the thinking setting is retried without it.
      if (!(e instanceof ProviderError && e.status === 400 && /think/i.test(e.message))) throw e;
      const { thinkingConfig: _t, ...gen } = body.generationConfig;
      data = await postJson(this.name, this.fetcher ?? defaultFetch(), url, { 'x-goog-api-key': this.key }, { ...body, generationConfig: gen }, this.timeoutMs);
    }
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts ?? []).filter((p: any) => typeof p?.text === 'string' && !p.thought).map((p: any) => p.text).join('');
    if (!text) {
      const why = data?.promptFeedback?.blockReason ?? cand?.finishReason ?? 'empty reply';
      throw new ProviderError(this.name, 200, `no answer was returned (${why})`);
    }
    const u = data?.usageMetadata ?? {};
    const inputTokens = Number(u.promptTokenCount ?? 0);
    const outputTokens = Number(u.candidatesTokenCount ?? 0) + Number(u.thoughtsTokenCount ?? 0);
    return { text, inputTokens, outputTokens, costInr: costInr(this.model, inputTokens, outputTokens) };
  }
}

// ───────────────────────── Anthropic Claude ─────────────────────────
// Raw Messages API over fetch (no SDK) because this module must load unchanged in the browser and in Deno with
// no added packages. Notes for the current models: sampling parameters and assistant prefill are not sent
// (they are rejected); thinking is left at the model default and max_tokens gets headroom for it.
const ANTHROPIC_THINKING_HEADROOM = 4096;
export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic';
  readonly model: string;
  private key: string; private fetcher: FetchLike | null; private timeoutMs: number; private baseUrl: string; private tier: Tier;
  constructor(apiKey: string, opts: LLMOptions = {}) {
    if (!apiKey || !apiKey.trim()) throw new NoProvider('The Anthropic key is not set up.');
    this.key = apiKey.trim(); this.tier = opts.tier ?? 'fast'; this.model = opts.model ?? MODELS.anthropic[this.tier];
    this.fetcher = opts.fetch ?? null; this.timeoutMs = opts.timeoutMs ?? 180_000;
    this.baseUrl = (opts.baseUrl ?? 'https://api.anthropic.com').replace(/\/+$/, '');
  }
  async complete(req: LLMRequest): Promise<LLMResponse> {
    const content: unknown[] = (req.images ?? []).map((img) => { const { mime, data } = splitDataUrl(img); return { type: 'image', source: { type: 'base64', media_type: mime, data } }; });
    content.push({ type: 'text', text: req.prompt });
    const system = [req.system, req.json ? JSON_NOTE : ''].filter(Boolean).join('\n\n');
    const body = {
      model: this.model,
      max_tokens: Math.min(64000, (req.maxTokens ?? 8192) + ANTHROPIC_THINKING_HEADROOM),
      ...(system ? { system } : {}),
      ...(this.tier === 'fast' ? { output_config: { effort: 'low' } } : {}),
      messages: [{ role: 'user', content }],
    };
    const data = await postJson(this.name, this.fetcher ?? defaultFetch(), `${this.baseUrl}/v1/messages`, { 'x-api-key': this.key, 'anthropic-version': '2023-06-01' }, body, this.timeoutMs);
    if (data?.stop_reason === 'refusal') throw new ProviderError(this.name, 200, 'the model declined to answer this request');
    const text = (Array.isArray(data?.content) ? data.content : []).filter((b: any) => b?.type === 'text' && typeof b.text === 'string').map((b: any) => b.text).join('');
    if (!text) throw new ProviderError(this.name, 200, `no answer was returned (${data?.stop_reason ?? 'empty reply'})`);
    const u = data?.usage ?? {};
    const inputTokens = Number(u.input_tokens ?? 0) + Number(u.cache_creation_input_tokens ?? 0) + Number(u.cache_read_input_tokens ?? 0);
    const outputTokens = Number(u.output_tokens ?? 0);
    return { text, inputTokens, outputTokens, costInr: costInr(this.model, inputTokens, outputTokens) };
  }
}

/** The provider for a task, or NoProvider when the route is 'local' (callers then use the built-in logic). */
export function makeLLM(task: LLMTask, keys: LLMKeys, prefer: string = 'auto', opts: Omit<LLMOptions, 'tier' | 'model'> = {}): LLMProvider {
  const route = routeModel(task, keys, prefer);
  if (route.provider === 'gemini') return new GeminiProvider(keys.gemini!, { ...opts, tier: route.tier });
  if (route.provider === 'anthropic') return new AnthropicProvider(keys.anthropic!, { ...opts, tier: route.tier });
  throw new NoProvider();
}
