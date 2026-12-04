import { describe, it, expect } from 'vitest';
import { t, STRINGS, STRING_KEYS, LANGS, isLang, parentDigest } from './i18n';
import { WELLBEING_REPLY, BLOCKED_REPLY } from './safety';

const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('i18n dictionaries', () => {
  it('Hindi and Telugu have every English key and nothing extra', () => {
    for (const lang of ['hi', 'te'] as const) {
      const keys = Object.keys(STRINGS[lang]);
      expect(STRING_KEYS.filter((k) => !keys.includes(k)), lang + ' missing').toEqual([]);
      expect(keys.filter((k) => !STRING_KEYS.includes(k)), lang + ' extra').toEqual([]);
    }
  });
  it('keeps the same {placeholders} in every language', () => {
    for (const k of STRING_KEYS) for (const lang of ['hi', 'te'] as const) expect(vars(STRINGS[lang][k]), `${lang}:${k}`).toBe(vars(STRINGS.en[k]));
  });
  it('uses native script (not English copies) for most Hindi/Telugu strings', () => {
    const hi = STRING_KEYS.filter((k) => /[ऀ-ॿ]/.test(STRINGS.hi[k])).length;
    const te = STRING_KEYS.filter((k) => /[ఀ-౿]/.test(STRINGS.te[k])).length;
    expect(hi / STRING_KEYS.length).toBeGreaterThan(0.9); expect(te / STRING_KEYS.length).toBeGreaterThan(0.9);
  });
  it('no empty strings, no stray script mixing', () => {
    for (const lang of ['en', 'hi', 'te'] as const) for (const [k, v] of Object.entries(STRINGS[lang])) {
      expect(v.trim().length, `${lang}:${k}`).toBeGreaterThan(0);
      if (lang === 'hi') expect(/[ఀ-౿]/.test(v), `hi:${k}`).toBe(false);
      if (lang === 'te') expect(/[ऀ-ॿ]/.test(v), `te:${k}`).toBe(false);
    }
  });
  it('safety replies shown to students match the tutor strings', () => {
    expect(STRINGS.en['tutor.wellbeing']).toBe(WELLBEING_REPLY);
    expect(STRINGS.en['tutor.keep_kind']).toBe(BLOCKED_REPLY);
  });
});

describe('t()', () => {
  it('looks up, falls back, interpolates', () => {
    expect(t('common.ok')).toBe('OK');
    expect(t('greeting.hello', 'hi', { name: 'रवि' })).toContain('रवि');
    expect(t('greeting.hello', 'te', { name: 'Ravi' })).toContain('Ravi');
    expect(t('no.such.key', 'hi')).toBe('no.such.key');
    expect(t('common.ok', 'xx' as never)).toBe('OK');
    expect(t('greeting.hello', 'en')).toBe('Hello, {name}!');
    expect(t('greeting.hello', 'en', { name: 0 })).toBe('Hello, 0!');
  });
  it('does not treat "$&" in values as a replacement pattern', () => {
    expect(t('greeting.hello', 'en', { name: "$& $1 $'" })).toBe("Hello, $& $1 $'!");
  });
  it('LANGS/isLang', () => {
    expect(LANGS.map((l) => l.id)).toEqual(['en', 'hi', 'te']);
    expect(isLang('hi')).toBe(true); expect(isLang('fr')).toBe(false); expect(isLang(undefined)).toBe(false);
  });
});

describe('parentDigest', () => {
  const kinds = [
    { kind: 'daily', student: 'Asha', lessons: [{ subject: 'Maths', title: 'Fractions' }], dinner: ['What is 1/2 + 1/4?'], attendance: 'present', homework: 'Page 4', link: 'https://x.test/a' },
    { kind: 'weekly', student: 'Asha', lessonsAttended: 4, lessonsTotal: 5, worksheetsDone: 2, skillsMastered: ['Fractions'], skillsPractising: ['Decimals'], note: 'Good week' },
    { kind: 'worksheet', student: 'Asha', title: 'WS 1', subject: 'Maths', marks: 7.5, max: 10, strengths: ['a'], practise: ['b'], needsReview: true },
    { kind: 'replay', student: 'Asha', title: 'Fractions', minutes: 12, link: 'https://x.test/r' },
  ] as const;
  it('renders every kind in every language without leaking undefined/NaN or ranking words', () => {
    for (const lang of ['en', 'hi', 'te'] as const) for (const d of kinds) {
      const m = parentDigest(lang, d as never);
      expect(m).not.toMatch(/undefined|NaN|\[object/);
      expect(m).not.toMatch(/\brank\b|\btopper\b|\bbehaviou?r\b|wellbeing/i);
      expect(m.length).toBeGreaterThan(20);
    }
  });
  it('uses native script for hi/te and the student name', () => {
    expect(parentDigest('hi', kinds[0] as never)).toMatch(/[ऀ-ॿ]/);
    expect(parentDigest('te', kinds[0] as never)).toMatch(/[ఀ-౿]/);
    expect(parentDigest('en', { kind: 'daily', student: '  ', lessons: [] })).toContain('Your child');
    expect(parentDigest('hi', { kind: 'daily', student: '', lessons: [] })).toContain('आपका बच्चा');
  });
  it('omits empty sections and formats numbers', () => {
    const m = parentDigest('en', { kind: 'worksheet', student: 'A', title: 'T', marks: 7.5, max: 10 });
    expect(m).toContain('7.5'); expect(m).not.toMatch(/Strengths|practise/i);
  });
  it('unknown language falls back to English', () => {
    expect(parentDigest('xx' as never, kinds[3] as never)).toBe(parentDigest('en', kinds[3] as never));
  });
});
