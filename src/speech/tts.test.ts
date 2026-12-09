import { beforeEach, describe, expect, it, vi } from 'vitest';

const tts = vi.fn();
vi.mock('../lib/api', () => ({ api: { tts: (...a: unknown[]) => tts(...a) } }));
vi.mock('idb-keyval', () => { const m = new Map<string, unknown>(); return { get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => { m.set(k, v); } }; });

import { BROWSER_RATE, _resetVendorProbe, autoTTS, probeVendor, speechWarmer, ttsFor, vendorKnown, warmVendorAudio } from './index';
import { set as idbSet } from 'idb-keyval';
import { pickVoice } from './wordmap';

const settings = (providers: Record<string, string>) => ({ org_id: 'org1', providers, avatar: { name: 'Meera', voice: '', skin: '', accent: '' } }) as any;
beforeEach(async () => { tts.mockReset(); _resetVendorProbe(); await idbSet('tts:vendor:available', undefined); });

describe('which voice does a school get?', () => {
  it('Sarvam when the school chose it', () => { expect(ttsFor(settings({ tts: 'sarvam' })).name).toBe('sarvam'); });
  it('the browser voice when the school chose that', () => { expect(['browser', 'clock']).toContain(ttsFor(settings({ tts: 'browser' })).name); });
  it('"auto" (Sarvam if the server has a key) when nothing was chosen', () => { expect(ttsFor(settings({})).name).toBe('auto'); });
  it('browser with no school settings at all', () => { expect(['browser', 'clock']).toContain(ttsFor(null).name); });
  it('browser voices are a little slower than the pace asked for', () => { expect(BROWSER_RATE).toBeGreaterThanOrEqual(0.85); expect(BROWSER_RATE).toBeLessThan(1); });
});

describe('finding out whether a key exists', () => {
  it('a server that returns audio turns Sarvam on', async () => {
    tts.mockResolvedValue({ audio: 'AAAA', provider: 'sarvam' });
    expect(vendorKnown('org1')).toBeUndefined();
    await probeVendor('org1');
    expect(vendorKnown('org1')).toBe(true);
  });
  it('no key → browser voice stays', async () => {
    tts.mockResolvedValue({ audio: null, provider: 'none' });
    await probeVendor('org1');
    expect(vendorKnown('org1')).toBe(false);
  });
  it('offline: stays unknown and asks again later', async () => {
    tts.mockRejectedValue(new Error('Failed to fetch'));
    await probeVendor('org1');
    expect(vendorKnown('org1')).toBeUndefined();
    tts.mockResolvedValue({ audio: 'AAAA' });
    await probeVendor('org1');
    expect(vendorKnown('org1')).toBe(true);
  });
  it('speaking before the answer is known never blocks and starts the check', async () => {
    tts.mockResolvedValue({ audio: null });
    const v = autoTTS('org1');
    const h = v.speak('One two three.', { lang: 'en' });
    expect(typeof h.cancel).toBe('function');
    h.cancel();
    await vi.waitFor(() => expect(vendorKnown('org1')).toBe(false));
    expect(tts).toHaveBeenCalledTimes(1);
  });
});

describe('voice cache warming', () => {
  it('fetches every chunk of a line once and reports how many it got', async () => {
    tts.mockResolvedValue({ audio: 'AAAA' });
    const n = await warmVendorAudio('Hello class. Today we learn fractions.', 'en', 'org1');
    expect(n).toBe(1);                                       // short lines are one chunk
    await warmVendorAudio('Hello class. Today we learn fractions.', 'en', 'org1');
    expect(tts).toHaveBeenCalledTimes(1);                    // second time: cache
  });
  it('a failing vendor is reported as nothing cached, never as an error', async () => {
    tts.mockRejectedValue(new Error('500'));
    expect(await warmVendorAudio('Some other line to say.', 'en', 'org1')).toBe(0);
  });
  it('the warmer does nothing for the browser voice', async () => {
    speechWarmer(settings({ tts: 'browser' }))('x y z', 'en');
    expect(tts).not.toHaveBeenCalled();
  });
  it('the warmer warms for a Sarvam school', async () => {
    tts.mockResolvedValue({ audio: 'AAAA' });
    speechWarmer(settings({ tts: 'sarvam' }))('A brand new line for the warmer.', 'en');
    await vi.waitFor(() => expect(tts).toHaveBeenCalledTimes(1));
  });
});

describe('Indian voices first', () => {
  const v = (name: string, lang: string) => ({ name, lang });
  it('prefers an en-IN voice, and among them a named Indian one', () => {
    const list = [v('Google US English', 'en-US'), v('English India', 'en-IN'), v('Microsoft Neerja Online (Natural) - English (India)', 'en-IN'), v('Daniel', 'en-GB')];
    expect(pickVoice(list, 'en')?.name).toMatch(/Neerja/);
  });
  it('falls back to Hindi / Telugu locale voices for those languages', () => {
    expect(pickVoice([v('Google US English', 'en-US'), v('Google हिन्दी', 'hi-IN')], 'hi')?.lang).toBe('hi-IN');
    expect(pickVoice([v('Shruti', 'te-IN'), v('Heera', 'hi-IN')], 'te')?.lang).toBe('te-IN');
  });
});
