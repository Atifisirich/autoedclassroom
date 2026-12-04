// WhatsApp (parent messages) behind one interface. No vendor is required: the default is a stub that sends nothing.
// Environment variables (edge function secrets):
//   WHATSAPP_PROVIDER         'stub' (default, sends nothing) | 'meta' (WhatsApp Cloud API)
//   WHATSAPP_ACCESS_TOKEN     permanent token for the Cloud API         (provider 'meta')
//   WHATSAPP_PHONE_NUMBER_ID  the sending number's id                   (provider 'meta')
//   WHATSAPP_API_VERSION      optional, default v21.0
//   WHATSAPP_TEMPLATE_DIGEST  optional approved template name; when set the body is sent as its single {{1}} variable
// Sending also needs school_settings.whatsapp_live = true and the parent's consent (checked by the caller).
import type { FetchLike } from './llm.ts';
import { ProviderError } from './llm.ts';

export interface WhatsAppMessage { to: string; body: string; language?: string; dedupeKey?: string }
export interface WhatsAppResult { ok: boolean; id?: string; error?: string }
export interface WhatsAppSender { name: string; live: boolean; send(m: WhatsAppMessage): Promise<WhatsAppResult> }

/** Digits only, India default (10 digits → 91…). Returns '' when it cannot be a phone number. */
export function normalisePhone(raw: string | null | undefined, defaultCountry = '91'): string {
  const d = String(raw ?? '').replace(/[^\d]/g, '');
  if (d.length === 10) return defaultCountry + d;
  if (d.length === 11 && d.startsWith('0')) return defaultCountry + d.slice(1);
  return d.length >= 11 && d.length <= 15 ? d : '';
}

export class StubWhatsApp implements WhatsAppSender {
  readonly name = 'stub'; readonly live = false;
  sent: WhatsAppMessage[] = [];
  async send(m: WhatsAppMessage): Promise<WhatsAppResult> { this.sent.push(m); return { ok: true, id: `stub-${this.sent.length}` }; }
}

export class MetaWhatsApp implements WhatsAppSender {
  readonly name = 'meta'; readonly live = true;
  constructor(private o: { token: string; phoneNumberId: string; version?: string; template?: string; fetch?: FetchLike }) {
    if (!o.token || !o.phoneNumberId) throw new ProviderError('whatsapp', 0, 'WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required');
  }
  async send(m: WhatsAppMessage): Promise<WhatsAppResult> {
    const f: FetchLike = this.o.fetch ?? ((u, i) => (globalThis as any).fetch(u, i));
    const to = normalisePhone(m.to);
    if (!to) return { ok: false, error: 'no valid phone number' };
    const payload = this.o.template
      ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: this.o.template, language: { code: m.language || 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: m.body.slice(0, 1000) }] }] } }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: m.body.slice(0, 4000) } };
    try {
      const res = await f(`https://graph.facebook.com/${this.o.version ?? 'v21.0'}/${encodeURIComponent(this.o.phoneNumberId)}/messages`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.o.token}` }, body: JSON.stringify(payload),
      });
      const text = await res.text(); let j: any = null; try { j = JSON.parse(text); } catch { /* keep null */ }
      if (!res.ok) return { ok: false, error: String(j?.error?.message ?? `request failed (${res.status})`).slice(0, 200) };
      return { ok: true, id: j?.messages?.[0]?.id };
    } catch { return { ok: false, error: 'the service could not be reached' }; }
  }
}

export function pickWhatsApp(env: Record<string, string | undefined | null>, opts: { fetch?: FetchLike } = {}): WhatsAppSender {
  const p = String(env?.WHATSAPP_PROVIDER ?? 'stub').toLowerCase();
  const token = String(env?.WHATSAPP_ACCESS_TOKEN ?? ''); const id = String(env?.WHATSAPP_PHONE_NUMBER_ID ?? '');
  if (p === 'meta' && token && id) return new MetaWhatsApp({ token, phoneNumberId: id, version: env?.WHATSAPP_API_VERSION || undefined, template: env?.WHATSAPP_TEMPLATE_DIGEST || undefined, fetch: opts.fetch });
  return new StubWhatsApp();
}
