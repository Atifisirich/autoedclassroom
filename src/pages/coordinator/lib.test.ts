import { describe, expect, it } from 'vitest';
import { moveBefore, moveStep, normaliseMix, toLocalInput } from './lib';

describe('coordinator lib', () => {
  it('moves one step and ignores the ends', () => {
    expect(moveStep(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveStep(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveStep(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
  it('drops before a target or at the end', () => {
    expect(moveBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveBefore(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
    expect(moveBefore(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
  });
  it('normalises a mix to 100', () => {
    const m = normaliseMix({ easy: 50, medium: 30, hard: 30 });
    expect(m.easy + m.medium + m.hard).toBe(100);
    expect(normaliseMix({ a: 0, b: 0, c: 0, d: 0 })).toEqual({ a: 25, b: 25, c: 25, d: 25 });
  });
  it('formats datetime-local', () => { expect(toLocalInput('')).toBe(''); expect(toLocalInput('2026-12-21T10:30:00')).toBe('2026-12-21T10:30'); });
});
