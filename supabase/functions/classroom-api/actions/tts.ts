// tts — Sarvam voice when the school chose it and a key exists; otherwise the device voice (audio: null).
import { wavSeconds, SarvamTTS } from '../../../../src/shared/providers/index.ts';
import { cacheGet, cachePut, HttpError, logUsage, paidAllowed, sha, str, type Ctx } from '../lib.ts';

const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Joins several WAV clips (same format) into one. */
export function mergeWav(clips: string[]): string {
  if (clips.length === 1) return clips[0];
  const parts = clips.map(unb64);
  const dataAt = (w: Uint8Array) => { for (let i = 12; i + 8 <= w.length; i++) if (w[i] === 0x64 && w[i + 1] === 0x61 && w[i + 2] === 0x74 && w[i + 3] === 0x61) return i + 8; return 44; };
  const head = parts[0].slice(0, dataAt(parts[0]));
  const pcm = parts.map((w) => w.subarray(dataAt(w)));
  const total = pcm.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(head.length + total);
  out.set(head, 0); let o = head.length;
  for (const p of pcm) { out.set(p, o); o += p.length; }
  const dv = new DataView(out.buffer);
  dv.setUint32(4, out.length - 8, true); dv.setUint32(head.length - 4, total, true);
  return b64(out);
}

export async function tts(ctx: Ctx) {
  const org = str(ctx.body.org_id, 'org_id');
  const text = str(ctx.body.text, 'text', 4000).trim();
  const lang = ['en', 'hi', 'te'].includes(ctx.body.lang) ? ctx.body.lang : 'en';
  const grant = (await ctx.grants()).find((g) => g.org_id === org);
  if (!grant) throw new HttpError(403, "You don't have access to this.");

  const p = await ctx.providers(org, grant.branch_id);
  const voice = p.tts;
  if (!voice || !(voice instanceof SarvamTTS) || !(await paidAllowed(ctx, org, grant.branch_id))) return { audio: null, provider: 'browser' };

  const key = `tts:sarvam:${lang}:${await sha(text)}`;
  const hit = await cacheGet<{ audio: string }>(ctx, key);
  if (hit?.audio) { await logUsage(ctx, { org_id: org, branch_id: grant.branch_id ?? undefined, section_id: grant.section_id ?? undefined, student_id: grant.student_id ?? undefined, feature: 'tts', provider: 'sarvam', chars: text.length, cached: true, cost_inr: 0 }); return { audio: hit.audio, provider: 'sarvam' }; }
  try {
    const r = await voice.synthesize(text, { lang });
    if (!r.audios.length) return { audio: null, provider: 'browser' };
    const audio = mergeWav(r.audios);
    await logUsage(ctx, { org_id: org, branch_id: grant.branch_id ?? undefined, section_id: grant.section_id ?? undefined, student_id: grant.student_id ?? undefined, feature: 'tts', provider: 'sarvam', chars: r.chars, seconds: wavSeconds(audio) ?? undefined, cost_inr: r.costInr });
    await cachePut(ctx, key, 'tts', { audio });
    return { audio, provider: 'sarvam' };
  } catch {
    return { audio: null, provider: 'browser' }; // the device voice takes over
  }
}
