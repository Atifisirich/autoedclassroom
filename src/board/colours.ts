import type { BoardColour } from './engine';

export const INK: Record<BoardColour, string> = {
  ink: '#1b2430', blue: '#2563d9', red: '#d64545', green: '#178a5c', orange: '#e07b1a', purple: '#7a4fd6', grey: '#7b8794',
};
export const TINT: Record<BoardColour, string> = {
  ink: 'rgba(27,36,48,.10)', blue: 'rgba(47,111,237,.16)', red: 'rgba(214,69,69,.16)', green: 'rgba(31,157,107,.18)',
  orange: 'rgba(242,154,48,.22)', purple: 'rgba(122,79,214,.16)', grey: 'rgba(123,135,148,.16)',
};
/** Marker colours for highlight (stronger than TINT, still see-through). */
export const MARKER: Record<BoardColour, string> = {
  ink: 'rgba(255,221,87,.55)', orange: 'rgba(255,196,77,.6)', blue: 'rgba(120,180,255,.5)', red: 'rgba(255,140,140,.5)',
  green: 'rgba(130,225,170,.55)', purple: 'rgba(196,160,255,.5)', grey: 'rgba(190,198,206,.6)',
};
export const HAND = "var(--hand, 'Caveat', 'Comic Sans MS', cursive)";
export const PRINT = "var(--font, 'Inter', system-ui, sans-serif)";

export function ink(c?: BoardColour | null): string { return INK[c ?? 'ink']; }
/** Shape fill: a board colour name gives a soft tint; anything else is used as a CSS colour. */
export function fillOf(f?: string | null): string {
  if (!f) return 'none';
  return (TINT as Record<string, string>)[f] ?? f;
}
