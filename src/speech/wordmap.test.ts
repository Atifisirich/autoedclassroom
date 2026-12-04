import { describe, expect, it } from 'vitest';
import { words } from '../shared/types';
import { charProportionalStarts, charToWord, groupChunks, pickVoice, splitSentences, startOffsets, wordAt, wordDurations, wordStarts } from './wordmap';

describe('word index mapping for speech boundary events', () => {
  const text = '  A fraction   is a part of a whole.  ';
  it('finds the start of every word, matching words()', () => {
    const starts = wordStarts(text);
    expect(starts.length).toBe(words(text).length);
    expect(starts.map((s) => text.slice(s).split(/\s/)[0])).toEqual(words(text));
  });
  it('maps a charIndex to the word being spoken', () => {
    const starts = wordStarts(text);
    expect(charToWord(starts, 0)).toBe(0);             // leading spaces → first word
    expect(charToWord(starts, starts[1])).toBe(1);     // exactly at a word start
    expect(charToWord(starts, starts[1] + 3)).toBe(1); // inside a word
    expect(charToWord(starts, starts[2] - 1)).toBe(1); // gap before the next word
    expect(charToWord(starts, 9999)).toBe(starts.length - 1);
    expect(charToWord([], 5)).toBe(0);
  });
  it('handles Hindi text', () => {
    const hi = 'भिन्न किसी पूरे का एक भाग है।';
    const starts = wordStarts(hi);
    expect(starts.length).toBe(7);
    expect(charToWord(starts, hi.indexOf('पूरे') + 1)).toBe(2);
  });
});

describe('sentence splitting keeps global word indexes', () => {
  const text = 'Look at this pizza. It has 8 equal slices! If we eat 3 slices, what fraction is left? e.g. 3.5 is not a slice count. 1. Count the slices. Then write the fraction';
  it('chunks cover every word once, in order', () => {
    const chunks = splitSentences(text);
    const all = words(text);
    expect(chunks.length).toBeGreaterThan(3);
    let next = 0;
    for (const c of chunks) {
      expect(c.offset).toBe(next);
      expect(words(c.text).length).toBe(c.count);
      expect(words(c.text)).toEqual(all.slice(c.offset, c.offset + c.count));
      next += c.count;
    }
    expect(next).toBe(all.length);
  });
  it('splits at sentence ends but not at abbreviations, decimals or list numbers', () => {
    const chunks = splitSentences(text).map((c) => c.text);
    expect(chunks[0]).toBe('Look at this pizza.');
    expect(chunks[1]).toBe('It has 8 equal slices!');
    expect(chunks.some((c) => c.startsWith('e.g. 3.5 is not'))).toBe(true);
    expect(chunks.some((c) => c === '1. Count the slices.')).toBe(true);
  });
  it('breaks very long sentences and never loses words', () => {
    const long = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
    const chunks = splitSentences(long, 80);
    expect(chunks.every((c) => c.text.length <= 80)).toBe(true);
    expect(chunks.reduce((s, c) => s + c.count, 0)).toBe(120);
    expect(chunks[chunks.length - 1].offset + chunks[chunks.length - 1].count).toBe(120);
  });
  it('a boundary inside chunk n maps to the right global word', () => {
    const chunks = splitSentences(text);
    const c = chunks[2];
    const local = charToWord(wordStarts(c.text), c.text.indexOf('eat'));
    expect(words(text)[c.offset + local]).toBe('eat');
  });
  it('grouping keeps offsets and counts', () => {
    const chunks = splitSentences(text);
    const grouped = groupChunks(chunks, 90);
    expect(grouped.length).toBeLessThan(chunks.length);
    let next = 0;
    for (const g of grouped) { expect(g.offset).toBe(next); expect(words(g.text).length).toBe(g.count); next += g.count; }
    expect(next).toBe(words(text).length);
  });
  it('handles empty text', () => { expect(splitSentences('   ')).toEqual([]); });
});

describe('estimated word clock', () => {
  it('runs at about 165 words a minute and scales with rate', () => {
    const list = words('the cat sat on the mat and the dog ran to the big red barn again today');
    const total = wordDurations(list, 1).reduce((s, d) => s + d, 0);
    const wpm = (list.length / total) * 60000;
    expect(wpm).toBeGreaterThan(130); expect(wpm).toBeLessThan(200);
    const slow = wordDurations(list, 0.5).reduce((s, d) => s + d, 0);
    expect(slow / total).toBeCloseTo(2, 1);
  });
  it('start offsets are increasing and wordAt finds the current word', () => {
    const starts = startOffsets([100, 200, 300]);
    expect(starts).toEqual([0, 100, 300]);
    expect(wordAt(starts, 0)).toBe(0); expect(wordAt(starts, 150)).toBe(1); expect(wordAt(starts, 5000)).toBe(2);
    expect(wordAt([50, 100], 10)).toBe(-1);
  });
  it('shares an audio clip out by characters', () => {
    const starts = charProportionalStarts(['a', 'bbbbbbb', 'cc'], 1300);
    expect(starts[0]).toBe(0);
    expect(starts[1]).toBeCloseTo(200); expect(starts[2]).toBeCloseTo(1000);
  });
});

describe('voice choice', () => {
  const voices = [
    { name: 'US English', lang: 'en-US', localService: true },
    { name: 'UK English', lang: 'en-GB', localService: true },
    { name: 'Google हिन्दी', lang: 'hi-IN', localService: false },
    { name: 'English India', lang: 'en_IN', localService: false },
    { name: 'Lekha', lang: 'hi-IN', localService: true },
  ];
  it('prefers Indian English, then British, then American', () => {
    expect(pickVoice(voices, 'en')?.name).toBe('English India');
    expect(pickVoice(voices.filter((v) => v.lang !== 'en_IN'), 'en')?.name).toBe('UK English');
  });
  it('uses on-device voices when offline', () => {
    expect(pickVoice(voices, 'en', undefined, true)?.name).toBe('UK English');
    expect(pickVoice(voices, 'hi', undefined, true)?.name).toBe('Lekha');
  });
  it('honours the school voice when it fits the language, and returns null when no voice exists', () => {
    expect(pickVoice(voices, 'en', 'US English')?.name).toBe('US English');
    expect(pickVoice(voices, 'hi', 'US English')?.lang).toBe('hi-IN');
    expect(pickVoice(voices, 'te')).toBeNull();
  });
});
