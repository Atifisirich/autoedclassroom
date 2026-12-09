// Offline pack for a Teacher ID period: the whole Blueprint (with every seed's pre-built beat) and, when a vendor voice is
// in use, the audio of every beat, saved on the board before the period. If the internet fails, the BeatRunner carries on
// from this pack (seed beats) and the voice cache answers instantly.
import type { Blueprint, Lang } from '../shared/teaching/types';
import { cacheGet, cachePut } from './cache';
import { recapBeat, templateBeat } from '../live/beatRunner';
import type { BlueprintRecord } from '../live/stubs';

export interface PackMeta {
  blueprintId: string; topic: string; grade: number; subject: string; savedAt: string;
  seeds: number;
  /** Seeds that have a pre-built beat (what the offline lesson is made of). */
  prebuilt: number;
  langs: Lang[];
  audio: { cached: number; total: number };
}
interface StoredPack { v: 1; blueprint: Blueprint; meta: PackMeta }
const packKey = (id: string) => `pack:${id}`;
const INDEX_KEY = 'packs:index';

export interface DownloadProgress { phase: 'blueprint' | 'audio' | 'done'; done: number; total: number }
export interface DownloadOptions {
  blueprintId: string;
  /** Fetches the blueprint (api.blueprintGet). */
  get: (id: string) => Promise<BlueprintRecord>;
  langs?: Lang[];
  /** Saves the audio of one line in the voice cache; resolves with the number of clips cached. Omit for the browser voice (nothing to cache). */
  warm?: (text: string, lang: Lang) => Promise<number>;
  onProgress?: (p: DownloadProgress) => void;
  concurrency?: number;
  signal?: { aborted: boolean };
}

export function unwrap(rec: BlueprintRecord): Blueprint { return 'blueprint' in rec && rec.blueprint ? rec.blueprint : (rec as Blueprint); }
export function isBlueprint(b: unknown): b is Blueprint {
  const x = b as Partial<Blueprint> | null;
  return !!x && typeof x === 'object' && x.v === 2 && Array.isArray(x.seeds) && typeof x.topic === 'string';
}

/** Every line the offline lesson can say, in the languages asked for. */
export function packLines(bp: Blueprint, langs: Lang[] = ['en']): { text: string; lang: Lang }[] {
  const seen = new Set<string>();
  const out: { text: string; lang: Lang }[] = [];
  const add = (text: string | undefined, lang: Lang) => {
    const t = text?.trim();
    if (!t || seen.has(`${lang}|${t}`)) return;
    seen.add(`${lang}|${t}`); out.push({ text: t, lang });
  };
  const beats = [...bp.seeds.map((s) => s.beat).filter((b): b is NonNullable<typeof b> => !!b), templateBeat(bp, 0), recapBeat(bp, 0)];
  for (const b of beats) {
    add(b.narration, 'en');
    for (const l of langs) if (l !== 'en') add(b.translations?.[l], l);
  }
  return out;
}

/** Downloads and stores the pack. Audio problems never fail the download: the lesson can always run with the browser voice. */
export async function downloadPack(o: DownloadOptions): Promise<PackMeta> {
  const langs = o.langs?.length ? o.langs : (['en'] as Lang[]);
  o.onProgress?.({ phase: 'blueprint', done: 0, total: 1 });
  const bp = unwrap(await o.get(o.blueprintId));
  if (!isBlueprint(bp)) throw new Error('This is not a teaching blueprint.');
  o.onProgress?.({ phase: 'blueprint', done: 1, total: 1 });

  const lines = o.warm ? packLines(bp, langs) : [];
  let cached = 0, done = 0;
  const queue = [...lines];
  const worker = async () => {
    for (let l = queue.shift(); l && !o.signal?.aborted; l = queue.shift()) {
      try { const n = await o.warm!(l.text, l.lang); if (n > 0) cached++; } catch { /* the browser voice will do */ }
      o.onProgress?.({ phase: 'audio', done: ++done, total: lines.length });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency ?? 3, 6)) }, worker));

  const meta: PackMeta = {
    blueprintId: o.blueprintId, topic: bp.topic, grade: bp.grade, subject: bp.subject, savedAt: new Date().toISOString(),
    seeds: bp.seeds.length, prebuilt: bp.seeds.filter((s) => !!s.beat).length, langs, audio: { cached, total: lines.length },
  };
  await cachePut(packKey(o.blueprintId), { v: 1, blueprint: bp, meta } satisfies StoredPack);
  const ids = new Set((await cacheGet<string[]>(INDEX_KEY)) ?? []);
  ids.add(o.blueprintId);
  await cachePut(INDEX_KEY, [...ids]);
  o.onProgress?.({ phase: 'done', done: 1, total: 1 });
  return meta;
}

export async function loadPack(blueprintId: string): Promise<{ blueprint: Blueprint; meta: PackMeta } | null> {
  const p = await cacheGet<StoredPack>(packKey(blueprintId));
  return p && p.v === 1 && isBlueprint(p.blueprint) ? { blueprint: p.blueprint, meta: p.meta } : null;
}
export async function listPacks(): Promise<PackMeta[]> {
  const ids = (await cacheGet<string[]>(INDEX_KEY)) ?? [];
  const out: PackMeta[] = [];
  for (const id of ids) { const p = await loadPack(id); if (p) out.push(p.meta); }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
export async function removePack(blueprintId: string): Promise<void> {
  const ids = ((await cacheGet<string[]>(INDEX_KEY)) ?? []).filter((x) => x !== blueprintId);
  await cachePut(INDEX_KEY, ids);
  await cachePut(packKey(blueprintId), null);
}

/** Gets a blueprint for a period: from the server when online (and refreshes the pack), else from the pack on this device. */
export async function blueprintForPeriod(blueprintId: string, get: (id: string) => Promise<BlueprintRecord>, online: boolean): Promise<{ blueprint: Blueprint; fromPack: boolean }> {
  if (online) {
    try {
      const bp = unwrap(await get(blueprintId));
      if (isBlueprint(bp)) {
        const old = await loadPack(blueprintId);
        if (old) await cachePut(packKey(blueprintId), { v: 1, blueprint: bp, meta: { ...old.meta, savedAt: new Date().toISOString(), seeds: bp.seeds.length, prebuilt: bp.seeds.filter((s) => !!s.beat).length } } satisfies StoredPack);
        return { blueprint: bp, fromPack: false };
      }
    } catch { /* fall through to the pack */ }
  }
  const pack = await loadPack(blueprintId);
  if (!pack) throw new Error(online ? 'This lesson plan could not be loaded.' : 'This lesson is not saved on the board yet and there is no internet. Download it while connected.');
  return { blueprint: pack.blueprint, fromPack: true };
}
