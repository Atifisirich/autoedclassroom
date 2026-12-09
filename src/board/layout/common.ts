// Shared constants and helpers of the board layout engine (compile + critic). Pure TypeScript, deterministic.
// Board zones (1600 × 900):
//   title strip      y  30 – 138   (title, or the "so far" line after an automatic page break)
//   main column      x  60 – 880   y 150 – 812   (reading order: top to bottom)
//   figure column    x 900 – 1540  y 150 – 812   (figures; also the 2nd text column once the main column is full)
//   split halves     x  60 – 770  |  x 830 – 1540   (divider at x 800)
//   full width       x  60 – 1540  (number lines, timelines, recap strip: below everything else)
//   parking strip    y 836 – 878   (student questions parked for later)
import { BoardCommandSchema, type BoardCommand, type BoardCommandInput } from '../../shared/types';
import type { LayoutState } from '../../shared/teaching/types';
import type { DrawableCommand } from '../engine';
import { estimateBox, type Box } from '../layout.ts';

export const TOP = 150;
export const BOTTOM = 812;
export const STRIP_Y = 30;
export const SOFAR_Y = 44;
export const PARK_Y = 836;
export const PAGE_RIGHT = 1540;
export const GAP = 18;
export const MAX_ITEMS = 9;
export const MIN_FONT = 34;
export const DIVIDER_X = 800;

export type ZoneName = 'main' | 'fig' | 'left' | 'right' | 'full';
export interface Zone { name: ZoneName; x: number; w: number }
export const ZONES: Record<ZoneName, Zone> = {
  main: { name: 'main', x: 60, w: 820 },
  fig: { name: 'fig', x: 900, w: 640 },
  left: { name: 'left', x: 60, w: 710 },
  right: { name: 'right', x: 830, w: 710 },
  full: { name: 'full', x: 60, w: 1480 },
};

/** A fresh, empty board page. Create one per lesson and thread it through every `compileBeat` call. */
export function newLayoutState(): LayoutState {
  return { page: 0, used: [], cursorY: TOP, split: false, seq: 0, ids: {}, groups: {}, parked: [] };
}

/** Deep copy with the optional bookkeeping filled in, so foreign / minimal states work too. */
export function cloneState(s: LayoutState): LayoutState {
  const groups: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.groups ?? {})) groups[k] = [...v];
  return {
    page: Number.isFinite(s.page) ? s.page : 0,
    used: (s.used ?? []).map((u) => ({ ...u })),
    cursorY: Number.isFinite(s.cursorY) ? s.cursorY : TOP,
    split: !!s.split,
    seq: s.seq ?? 0,
    ids: { ...(s.ids ?? {}) },
    groups,
    pageTitle: s.pageTitle,
    parked: [...(s.parked ?? [])],
    splitLabels: s.splitLabels ? { ...s.splitLabels } : undefined,
  };
}

const NON_DRAWABLE = new Set(['page.new', 'page.goto', 'highlight', 'circle', 'underline', 'zoom', 'erase', 'clear', 'pointer.move']);
export function isDrawableType(type: string): boolean { return !NON_DRAWABLE.has(type); }

/** Parses a command (defaults filled in) and returns its estimated box, or null when it is invalid / draws nothing. */
export function measure(input: BoardCommandInput): { cmd: DrawableCommand; box: Box } | null {
  const r = BoardCommandSchema.safeParse(input);
  if (!r.success) return null;
  const c: BoardCommand = r.data;
  if (!isDrawableType(c.type)) return null;
  const cmd = c as DrawableCommand;
  const box = estimateBox(cmd);
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) return null;
  return { cmd, box };
}

type Loose = Record<string, unknown>;
/** Moves a command by (dx, dy): `at`, `points` of shapes / strokes, `from` / `to` of arrows. */
export function shiftCommand(c: BoardCommandInput, dx: number, dy: number): BoardCommandInput {
  const o: Loose = { ...(c as Loose) };
  const sh = (p: unknown): [number, number] => { const a = p as [number, number]; return [a[0] + dx, a[1] + dy]; };
  const type = o.type;
  if (Array.isArray(o.at)) o.at = sh(o.at);
  if ((type === 'shape.draw' || type === 'stroke') && Array.isArray(o.points)) o.points = (o.points as unknown[]).map(sh);
  if (type === 'arrow') { o.from = sh(o.from); o.to = sh(o.to); }
  return o as unknown as BoardCommandInput;
}

/** Area of the page that holds content (between the title strip and the parking strip). */
export function inArea(b: Box): boolean { return b.y + b.h > TOP - 2 && b.y < PARK_Y - 4; }
export function inParking(b: Box): boolean { return b.y >= PARK_Y - 4; }
export function inStrip(b: Box): boolean { return b.y + b.h <= TOP - 2; }
/** Does this id/box count towards the "no more than 9 things on a page" rule? (strips, dividers, boxes round text, captions and bars do not.) */
export function countsAsItem(id: string | undefined, b: Box): boolean {
  if (!(b.w > 0) || !(b.h > 0)) return false;
  if (inStrip(b) || inParking(b)) return false;
  return !/(-box|-div|-cap|\.b\d+)$/.test(id ?? '');
}

export const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
export const round = (n: number): number => Math.round(n);
export function clampInt(n: unknown, lo: number, hi: number): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : lo;
  return Math.max(lo, Math.min(hi, v));
}
