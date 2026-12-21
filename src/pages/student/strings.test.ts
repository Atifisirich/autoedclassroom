import { describe, expect, it } from 'vitest';
import { STRING_KEYS, STRINGS, tr } from './strings';

describe('student strings', () => {
  it('has English, Hindi and Telugu for every key', () => {
    const missing = STRING_KEYS.filter((k) => !STRINGS[k].en || !STRINGS[k].hi || !STRINGS[k].te);
    expect(missing).toEqual([]);
  });
  it('keeps the same {placeholders} in every language', () => {
    for (const k of STRING_KEYS) {
      const ph = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
      expect(ph(STRINGS[k].hi!), k).toBe(ph(STRINGS[k].en));
      expect(ph(STRINGS[k].te!), k).toBe(ph(STRINGS[k].en));
    }
  });
  it('fills placeholders and falls back to English', () => {
    expect(tr('prac.result', 'hi', { n: 3, m: 5 })).toContain('3');
    expect(tr('fb.recheck', 'te', { day: 'గురువారం' })).toContain('గురువారం');
  });
});
