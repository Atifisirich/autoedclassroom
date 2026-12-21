import { describe, expect, it, vi } from 'vitest';
import { WebPracticeLock, blockedShortcut, devtoolsLikely, examAccess, fromNativeEvent, lockIsSecure, webLockSupport, type LockEvent, type LockStatus } from './lock';

describe('web fallback detection (practice mode, not secure)', () => {
  it('blocks devtools, copy/paste, view-source, save/print, reload, screenshot keys', () => {
    expect(blockedShortcut({ key: 'F12' })).toBe('devtools');
    expect(blockedShortcut({ key: 'I', ctrlKey: true, shiftKey: true })).toBe('devtools');
    expect(blockedShortcut({ key: 'i', metaKey: true, altKey: true })).toBe('devtools');
    expect(blockedShortcut({ key: 'c', ctrlKey: true })).toBe('copy_paste');
    expect(blockedShortcut({ key: 'v', metaKey: true })).toBe('copy_paste');
    expect(blockedShortcut({ key: 'Insert', shiftKey: true })).toBe('copy_paste');
    expect(blockedShortcut({ key: 'u', ctrlKey: true })).toBe('view_source');
    expect(blockedShortcut({ key: 'p', ctrlKey: true })).toBe('print_save');
    expect(blockedShortcut({ key: 'F5' })).toBe('reload');
    expect(blockedShortcut({ key: 'PrintScreen' })).toBe('screenshot');
  });
  it('lets ordinary typing through', () => {
    for (const key of ['a', 'Z', '7', 'Enter', 'Backspace', ' ', 'ArrowLeft', 'Tab']) expect(blockedShortcut({ key })).toBeNull();
    expect(blockedShortcut({ key: 'a', shiftKey: true })).toBeNull();
  });
  it('devtools-resize heuristic', () => {
    expect(devtoolsLikely({ outerWidth: 1400, innerWidth: 1000, outerHeight: 900, innerHeight: 800 })).toBe(true);
    expect(devtoolsLikely({ outerWidth: 1400, innerWidth: 1385, outerHeight: 900, innerHeight: 800 })).toBe(false);
    expect(devtoolsLikely({ outerWidth: 0, innerWidth: 0, outerHeight: 0, innerHeight: 0 })).toBe(false);
  });
  it('web start is practice-only unless the school switched the requirement off', () => {
    expect(examAccess({ native: false, secureRequired: true }).mode).toBe('use_app');
    const open = examAccess({ native: false, secureRequired: false });
    expect(open.mode).toBe('web_allowed'); expect((open as any).note).toMatch(/not secure/i);
    expect(examAccess({ native: true, secureRequired: true }).mode).toBe('secure');
    expect(webLockSupport().secure).toBe(false);
  });
  it('never calls the browser lock secure', () => {
    const base: LockStatus = { native: false, locked: true, pinMode: 'none', pinned: false, deviceOwner: false, flagSecure: false, dnd: 'unsupported', overlayTouches: 0, focusLost: 0, backgrounded: 0, othersRan: false, practice: true };
    expect(lockIsSecure(base)).toBe(false);
    expect(lockIsSecure({ ...base, native: true, practice: false, flagSecure: true, pinMode: 'pinned' })).toBe(true);
    expect(lockIsSecure({ ...base, native: true, practice: false, flagSecure: false, pinMode: 'pinned' })).toBe(false);
    expect(lockIsSecure(null)).toBe(false);
  });
  it('WebPracticeLock reports blur, copy, paste, shortcuts and context menu, and stops after exit', async () => {
    const lock = new WebPracticeLock(document, window);
    const seen: LockEvent[] = []; lock.onEvent((e) => seen.push(e));
    const st = await lock.enter();
    expect(st.practice).toBe(true); expect(st.locked).toBe(true); expect(st.flagSecure).toBe(false);
    window.dispatchEvent(new Event('blur'));
    const paste = new Event('paste', { cancelable: true }); document.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    const cm = new Event('contextmenu', { cancelable: true }); document.dispatchEvent(cm); expect(cm.defaultPrevented).toBe(true);
    const key = new KeyboardEvent('keydown', { key: 'F12', cancelable: true }); document.dispatchEvent(key); expect(key.defaultPrevented).toBe(true);
    expect(seen.map((e) => e.type)).toEqual(expect.arrayContaining(['focus_lost', 'copy_paste', 'context_menu', 'devtools']));
    expect((await lock.status()).focusLost).toBe(1);
    await lock.exit();
    seen.length = 0; window.dispatchEvent(new Event('blur')); expect(seen).toEqual([]);
  });
  it('turns visibility changes into background / foreground with the time away', async () => {
    vi.useFakeTimers();
    const lock = new WebPracticeLock(document, window); const seen: LockEvent[] = []; lock.onEvent((e) => seen.push(e));
    await lock.enter();
    let vis: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(5000); vis = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
    const fg = seen.find((e) => e.type === 'foreground');
    expect(seen[0].type).toBe('background'); expect(fg?.durationMs).toBe(5000);
    await lock.exit(); vi.useRealTimers();
  });
});

describe('native event mapping', () => {
  it('maps plugin events and drops unknown ones', () => {
    expect(fromNativeEvent({ type: 'foreground', at: 5, durationMs: 1234 })).toEqual({ type: 'foreground', at: 5, durationMs: 1234, count: undefined });
    expect(fromNativeEvent({ type: 'overlay_touch', at: 1, count: 3 })?.count).toBe(3);
    expect(fromNativeEvent({ type: 'mystery' })).toBeNull();
  });
});
