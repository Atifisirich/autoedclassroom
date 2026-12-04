import { describe, expect, it } from 'vitest';
import { MetaWhatsApp, normalisePhone, pickWhatsApp, StubWhatsApp } from './whatsapp.ts';

describe('whatsapp', () => {
  it('defaults to the stub and normalises numbers', async () => {
    const s = pickWhatsApp({});
    expect(s).toBeInstanceOf(StubWhatsApp); expect(s.live).toBe(false);
    expect((await s.send({ to: '9876543210', body: 'hi' })).ok).toBe(true);
    expect(normalisePhone('+91 98765-43210')).toBe('919876543210'); expect(normalisePhone('123')).toBe('');
  });
  it('uses the Cloud API only with both secrets', async () => {
    expect(pickWhatsApp({ WHATSAPP_PROVIDER: 'meta' })).toBeInstanceOf(StubWhatsApp);
    const calls: any[] = [];
    const m = new MetaWhatsApp({ token: 't', phoneNumberId: '1', fetch: async (u, i) => { calls.push([u, i]); return { ok: true, status: 200, text: async () => '{"messages":[{"id":"w1"}]}' }; } });
    expect(await m.send({ to: '9876543210', body: 'hello' })).toEqual({ ok: true, id: 'w1' });
    expect(calls[0][0]).toContain('/1/messages');
  });
});
