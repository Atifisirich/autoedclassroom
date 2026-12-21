// Paper encryption at rest: AES-GCM with a random per-session key (Web Crypto). Each question is encrypted on its own and
// decrypted only when the student opens it, so the whole paper is never sitting in readable form on the device.
// The key lives in memory (default). It can be exported for crash-resume, but anyone who can read the device storage AND the
// key can read the paper: this raises the bar against casual inspection, it is not protection against a rooted device.
export interface Sealed { iv: string; ct: string }

const subtle = (): SubtleCrypto => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This device has no secure crypto. The exam cannot be stored safely.');
  return s;
};
export function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(b64: string): Uint8Array {
  const s = atob(b64); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out;
}
const enc = new TextEncoder(); const dec = new TextDecoder();

export const generateKey = (): Promise<CryptoKey> => subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
export const exportKey = async (k: CryptoKey): Promise<string> => toB64(await subtle().exportKey('raw', k));
export const importKey = (b64: string): Promise<CryptoKey> => subtle().importKey('raw', fromB64(b64) as BufferSource, 'AES-GCM', true, ['encrypt', 'decrypt']);

/** `aad` binds the ciphertext to its place (session + question id): a blob moved to another question will not decrypt. */
export async function encryptJson(key: CryptoKey, value: unknown, aad = ''): Promise<Sealed> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(value)));
  return { iv: toB64(iv), ct: toB64(ct) };
}
export async function decryptJson<T = unknown>(key: CryptoKey, sealed: Sealed, aad = ''): Promise<T> {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(sealed.iv) as BufferSource, additionalData: enc.encode(aad) }, key, fromB64(sealed.ct) as BufferSource);
  return JSON.parse(dec.decode(pt)) as T;
}
export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await subtle().digest('SHA-256', enc.encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}
/** Same stable text for the same answers, whatever the key order. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as any)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
