import { describe, expect, it } from 'vitest';
import { canonicalJson, decryptJson, encryptJson, exportKey, fromB64, generateKey, importKey, sha256Hex, toB64 } from './crypto';

describe('exam crypto', () => {
  it('round-trips a question', async () => {
    const k = await generateKey();
    const q = { id: 'q1', text: 'What is 2+2? ₹ हिन्दी', options: ['3', '4'] };
    const sealed = await encryptJson(k, q, 's1:q1');
    expect(sealed.ct).not.toContain('What is');
    expect(await decryptJson(k, sealed, 's1:q1')).toEqual(q);
  });
  it('uses a fresh iv every time', async () => {
    const k = await generateKey();
    const a = await encryptJson(k, { a: 1 }); const b = await encryptJson(k, { a: 1 });
    expect(a.iv).not.toBe(b.iv); expect(a.ct).not.toBe(b.ct);
  });
  it('refuses a different key, a different place (aad) and tampered data', async () => {
    const k = await generateKey(); const other = await generateKey();
    const s = await encryptJson(k, { x: 1 }, 's1:q1');
    await expect(decryptJson(other, s, 's1:q1')).rejects.toThrow();
    await expect(decryptJson(k, s, 's1:q2')).rejects.toThrow();
    const bytes = fromB64(s.ct); bytes[0] ^= 1;
    await expect(decryptJson(k, { ...s, ct: toB64(bytes) }, 's1:q1')).rejects.toThrow();
  });
  it('exports and re-imports a key (crash resume)', async () => {
    const k = await generateKey(); const s = await encryptJson(k, { ok: true });
    const k2 = await importKey(await exportKey(k));
    expect(await decryptJson(k2, s)).toEqual({ ok: true });
  });
  it('hashes and canonicalises answers independent of key order', async () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [1, 'x'] } })).toBe(canonicalJson({ a: { c: [1, 'x'], d: 2 }, b: 1 }));
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('base64 handles large buffers', () => {
    const big = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(Array.from(fromB64(toB64(big)))).toEqual(Array.from(big));
  });
});
