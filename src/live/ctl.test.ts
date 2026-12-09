import { describe, expect, it, vi } from 'vitest';
import { asLang, dispatchCtl } from './ctl';

const fake = () => ({ resume: vi.fn(), pause: vi.fn(), repeat: vi.fn(), skip: vi.fn(), explainAnotherWay: vi.fn(), skipToRecap: vi.fn(), slower: vi.fn(), faster: vi.fn(), setLang: vi.fn(), stop: vi.fn(), skipWait: vi.fn() });

describe('dispatchCtl', () => {
  it.each([
    ['play', 'resume'], ['pause', 'pause'], ['repeat', 'repeat'], ['back', 'repeat'], ['skip', 'skip'], ['simpler', 'explainAnotherWay'], ['another_way', 'explainAnotherWay'],
    ['slower', 'slower'], ['faster', 'faster'], ['recap', 'skipToRecap'], ['facilitator_script', 'stop'],
  ] as const)('%s calls runner.%s', (action, method) => {
    const r = fake();
    expect(dispatchCtl(r, action)).not.toBe('unsupported');
    expect(r[method]).toHaveBeenCalledTimes(1);
  });
  it('language switch normalises the value', () => {
    const r = fake();
    dispatchCtl(r, 'lang', 'te'); dispatchCtl(r, 'lang', 'fr'); dispatchCtl(r, 'lang');
    expect(r.setLang.mock.calls.map((c) => c[0])).toEqual(['te', 'en', 'en']);
    expect(asLang('hi')).toBe('hi');
  });
  it('the emergency stop also asks the board to show the facilitator script', () => { expect(dispatchCtl(fake(), 'facilitator_script')).toBe('ui'); });
  it('screen actions are left to the board', () => {
    for (const a of ['quiet', 'takeover', 'release', 'praise', 'answer_question', 'cold_call', 'end'] as const) { const r = fake(); expect(dispatchCtl(r, a)).toBe('ui'); expect(Object.values(r).every((f) => !f.mock.calls.length)).toBe(true); }
  });
  it('script-mode only actions are unsupported', () => { expect(dispatchCtl(fake(), 'harder')).toBe('unsupported'); expect(dispatchCtl(fake(), 'goto', 3)).toBe('unsupported'); });
});
