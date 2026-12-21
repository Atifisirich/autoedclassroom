import { describe, expect, it } from 'vitest';
import {
  allowedActions, canReview, countFlagsInText, countPlaceholders, EMPTY_FORM, fmtCost, fmtElapsed, formToRequest, linesToList, noteProblem, plainCheck,
  progressMessage, removeAt, setAt, splitFlags, validateForm, flagsMessage,
} from './blueprintLib';

describe('placeholders', () => {
  it('counts flags in text', () => {
    expect(countFlagsInText('[Reviewer: check the date] Mughals ruled. [Reviewer: check names]')).toBe(2);
    expect(countFlagsInText('plain')).toBe(0);
    expect(countFlagsInText(undefined)).toBe(0);
  });
  it('counts flags anywhere in a nested object', () => {
    const bp = { goals: ['a'], seeds: [{ goal: '[Reviewer: check x] y' }, { goal: 'ok', beat: { narration: '[Reviewer: check z]' } }] };
    expect(countPlaceholders(bp)).toBe(2);
  });
  it('splits text so flags can be highlighted', () => {
    expect(splitFlags('a [Reviewer: check b] c')).toEqual([{ text: 'a ', flag: false }, { text: '[Reviewer: check b]', flag: true }, { text: ' c', flag: false }]);
    expect(splitFlags('[Reviewer: check open')).toEqual([{ text: '[Reviewer: check open', flag: true }]);
    expect(splitFlags('')).toEqual([]);
  });
  it('words the count plainly', () => {
    expect(flagsMessage(12)).toBe('12 facts still need checking');
    expect(flagsMessage(1)).toBe('1 fact still needs checking');
    expect(flagsMessage(0)).toMatch(/No facts/);
  });
});

describe('role to actions', () => {
  it('lets any staff member submit a draft but not verify', () => {
    const a = allowedActions(['mentor'], 'draft');
    expect(a).toMatchObject({ canSave: true, submit: true, verify: false, sendBack: false, unverify: false });
  });
  it('lets reviewers and admins verify or send back what is in review', () => {
    for (const r of ['reviewer', 'admin'] as const) expect(allowedActions([r], 'in_review')).toMatchObject({ verify: true, sendBack: true, submit: false });
    expect(allowedActions(['coordinator'], 'in_review')).toMatchObject({ verify: false, sendBack: false });
  });
  it('lets only reviewers retire a verified blueprint and warns that saving returns it to draft', () => {
    expect(allowedActions(['reviewer'], 'verified')).toMatchObject({ unverify: true, saveReturnsToDraft: true });
    expect(allowedActions(['principal'], 'verified').unverify).toBe(false);
  });
  it('gives students and parents nothing', () => {
    expect(allowedActions(['student', 'parent'], 'draft')).toMatchObject({ canSave: false, submit: false });
    expect(allowedActions(['reviewer'], null).canSave).toBe(false);
    expect(canReview(['coordinator'])).toBe(false);
  });
});

describe('send-back note', () => {
  it('needs a few words', () => { expect(noteProblem('  ')).toBeTruthy(); expect(noteProblem('no')).toBeTruthy(); expect(noteProblem('Fix the date in step 3')).toBeNull(); });
});

describe('new blueprint form', () => {
  const good = { ...EMPTY_FORM, topic: 'Adding fractions', subject: 'Mathematics', grade: '6' };
  it('accepts a complete form', () => { expect(validateForm(good).ok).toBe(true); });
  it('explains what is missing', () => {
    const r = validateForm(EMPTY_FORM);
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors).sort()).toEqual(['grade', 'subject', 'topic']);
  });
  it('rejects bad class, board and period', () => {
    expect(validateForm({ ...good, grade: '13' }).errors.grade).toBeTruthy();
    expect(validateForm({ ...good, grade: '2.5' }).errors.grade).toBeTruthy();
    expect(validateForm({ ...good, board: 'IB' }).errors.board).toBeTruthy();
    expect(validateForm({ ...good, durationMin: '50' }).errors.durationMin).toBeTruthy();
  });
  it('builds the request', () => {
    expect(formToRequest({ ...good, topic: ' Adding fractions ', chapter: ' ' })).toEqual({ topic: 'Adding fractions', chapter: undefined, subject: 'Mathematics', grade: 6, board: 'CBSE', durationMin: 40 });
  });
});

describe('display helpers', () => {
  it('formats time and cost', () => {
    expect(fmtElapsed(42.9)).toBe('42 s'); expect(fmtElapsed(65)).toBe('1 min 05 s'); expect(fmtCost(1.5)).toBe('₹1.50');
    expect(progressMessage(3)).not.toBe(progressMessage(100));
  });
  it('uses plain words for check messages', () => { expect(plainCheck('3 seeds have no source; 2 placeholder(s)')).toBe('3 lesson steps have no source; 2 unfinished part(s)'); });
  it('edits lists immutably', () => {
    const a = [1, 2, 3];
    expect(setAt(a, 1, 9)).toEqual([1, 9, 3]); expect(removeAt(a, 0)).toEqual([2, 3]); expect(a).toEqual([1, 2, 3]);
    expect(linesToList('a\n\n b \n')).toEqual(['a', 'b']);
  });
});
