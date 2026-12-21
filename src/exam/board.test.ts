import { describe, expect, it } from 'vitest';
import { boardSummary, faceLabel, lastSeenLabel, lockLabel, presence, scoreRow, sortBoard, type BoardRow } from './board';

const row = (o: Partial<BoardRow> = {}): BoardRow => ({ student_id: 'x', name: 'A', exam_session_id: 's', status: 'in_progress', seat: null, paused: false, extra_minutes: 0, last_seen_ms_ago: 5000, live: { secure: true }, counts: {}, ...o });

describe('invigilator board helpers', () => {
  it('presence', () => {
    expect(presence(row())).toBe('online');
    expect(presence(row({ last_seen_ms_ago: 120_000 }))).toBe('offline');
    expect(presence(row({ last_seen_ms_ago: null }))).toBe('offline');
    expect(presence(row({ paused: true }))).toBe('paused');
    expect(presence(row({ status: 'submitted' }))).toBe('submitted');
    expect(presence(row({ status: 'not_started', exam_session_id: null }))).toBe('not_started');
  });
  it('labels', () => {
    expect(lastSeenLabel(null)).toBe('never'); expect(lastSeenLabel(3000)).toBe('just now'); expect(lastSeenLabel(30_000)).toBe('30 s ago'); expect(lastSeenLabel(600_000)).toBe('10 min ago');
    expect(lockLabel({ secure: true })).toBe('secure'); expect(lockLabel({ practice: true })).toBe('practice'); expect(lockLabel({ locked: true })).toBe('unlocked'); expect(lockLabel({})).toBe('unknown');
    expect(faceLabel('absent')).toBe('No face');
  });
  it('sorts the ones to look at first, then quiet tablets, and summarises', () => {
    const rows = [row({ name: 'Zed' }), row({ name: 'Amy', last_seen_ms_ago: 999_999 }), row({ name: 'Bo', counts: { devtools: 2, app_background: 3 } }), row({ name: 'Cy', status: 'submitted' }), row({ name: 'Di', status: 'not_started', exam_session_id: null })].map(scoreRow);
    const sorted = sortBoard(rows).map((r) => r.name);
    expect(sorted.slice(0, 2)).toEqual(['Bo', 'Amy']);
    expect(boardSummary(rows)).toEqual({ total: 5, online: 2, offline: 1, submitted: 1, notStarted: 1, paused: 0, look: 1 });
    expect(rows[2].review.reasons[0].kind).toBe('devtools');
  });
});
