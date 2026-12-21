// Timetable helpers shared by the Teacher ID admin page and tests.
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Overlapping periods on one day would make "what should the board teach now" ambiguous. Returns a message or null. */
export function overlaps(rows: { weekday: number; start_time: string; end_time: string }[]): string | null {
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j];
    if (a.weekday === b.weekday && a.start_time < b.end_time && b.start_time < a.end_time) return `${DAY_NAMES[a.weekday - 1]}: ${a.start_time}–${a.end_time} overlaps ${b.start_time}–${b.end_time}`;
    if (a.end_time <= a.start_time) return `${DAY_NAMES[a.weekday - 1]}: ${a.start_time}–${a.end_time} ends before it starts`;
  }
  return rows.length === 1 && rows[0].end_time <= rows[0].start_time ? 'A period ends before it starts' : null;
}
