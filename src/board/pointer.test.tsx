import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoardStage } from './BoardStage';
import { BoardEngine } from './engine';
import { POINTER_FADE_MS, POINTER_GLIDE_MS, POINTER_IDLE_MS, pointerFrame } from './elements/Pointer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function board(): BoardEngine {
  const e = new BoardEngine();
  e.apply({ type: 'text.write', id: 'a', content: 'Hello', at: [80, 150], size: 46 });
  return e;
}

describe('pointer.move', () => {
  it('validates, stores the pen on the engine and puts it away on a new page or hide', () => {
    const e = board();
    e.apply({ type: 'pointer.move', target: 'a' });
    expect(e.getState().pointer).toMatchObject({ target: 'a' });
    expect(e.getState().pointer!.bornAt).toBeGreaterThan(0);
    e.apply({ type: 'pointer.move', at: [400, 300] });
    expect(e.getState().pointer).toMatchObject({ at: [400, 300] });
    expect(e.getState().pointer!.target).toBeUndefined();
    e.apply({ type: 'pointer.move', hide: true });
    expect(e.getState().pointer).toBeNull();
    e.apply({ type: 'pointer.move', target: 'a' });
    e.apply({ type: 'page.new' });
    expect(e.getState().pointer).toBeNull();
    e.apply({ type: 'pointer.move', target: 'a' }, { instant: true });
    expect(e.getState().pointer!.bornAt).toBe(0);   // replayed instantly: placed, but not shown
  });

  it('draws a pen on the board while it is fresh, not for replays or missing targets', () => {
    const e = board();
    act(() => root.render(<BoardStage engine={e} />));
    expect(host.querySelector('[data-pointer]')).toBeNull();
    act(() => e.apply({ type: 'pointer.move', target: 'a' }));
    expect(host.querySelector('[data-pointer]')).toBeTruthy();
    expect(host.querySelectorAll('[data-el-type]').length).toBe(1);   // the pen is not a board element
    act(() => e.apply({ type: 'pointer.move', target: 'nothing' }));
    expect(host.querySelector('[data-pointer]')).toBeNull();
    act(() => e.apply({ type: 'pointer.move', target: 'a' }, { instant: true }));
    expect(host.querySelector('[data-pointer]')).toBeNull();
    act(() => e.apply({ type: 'pointer.move', at: [800, 450] }));
    expect(host.querySelector('[data-pointer]')?.getAttribute('transform')).toMatch(/translate\(/);
  });

  it('glides, then fades when idle', () => {
    const from: [number, number] = [0, 0], to: [number, number] = [400, 200];
    expect(pointerFrame(from, to, 1000, 1000, 1000).pos).toEqual([0, 0]);
    const mid = pointerFrame(from, to, 1000, 1000, 1000 + POINTER_GLIDE_MS / 2);
    expect(mid.pos[0]).toBeGreaterThan(200);   // eased
    const end = pointerFrame(from, to, 1000, 1000, 1000 + POINTER_GLIDE_MS);
    expect(end.pos).toEqual(to); expect(end.opacity).toBe(1);
    expect(pointerFrame(from, to, 1000, 1000, 1000 + POINTER_IDLE_MS + POINTER_FADE_MS / 2).opacity).toBeCloseTo(0.5, 1);
    expect(pointerFrame(from, to, 1000, 1000, 1000 + POINTER_IDLE_MS + POINTER_FADE_MS + 10).opacity).toBe(0);
  });
});
