import { describe, expect, it } from 'vitest';
import { addPage, deletePage, editPage, emptyNotebook, loadNotebook, markSaved, mergeRemote, pendingCount, pinOk, resolveKiosk, saveArgs, step, visiblePages } from './notebook';
import type { NoteRow } from '../lib/api';

const stroke = { c: '#000', w: 0.004, p: [[0.1, 0.1], [0.2, 0.2]] as [number, number][] };
const row = (o: Partial<NoteRow>): NoteRow => ({ id: 'n1', student_id: 's', subject: null, kind: 'hand', title: 'T', content: { strokes: [stroke] }, text_index: '', teacher_remark: null, stamped_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', ...o });

describe('e-note notebook', () => {
  it('adds, edits and navigates pages', () => {
    let nb = addPage(emptyNotebook(), 1); nb = addPage(nb, 2);
    expect(visiblePages(nb)).toHaveLength(2);
    expect(step(nb, -1).current).toBe(nb.pages[0].id);
    nb = editPage(nb, nb.pages[0].id, { strokes: [stroke] }, 5);
    expect(pendingCount(nb)).toBe(2);
  });
  it('does not send empty new pages, and keeps edits made during a save dirty', () => {
    let nb = addPage(emptyNotebook(), 1);
    expect(saveArgs(nb.pages[0], 's', 0)).toBeNull();
    nb = editPage(nb, nb.pages[0].id, { strokes: [stroke] }, 10);
    const a = saveArgs(nb.pages[0], 's', 0)!; expect(a.kind).toBe('hand'); expect(a.id).toBeUndefined();
    nb = editPage(nb, nb.pages[0].id, { title: 'x' }, 20);
    nb = markSaved(nb, nb.pages[0].id, 'srv', 10);
    expect(nb.pages[0].remoteId).toBe('srv'); expect(nb.pages[0].dirty).toBe(true);
    nb = markSaved(nb, nb.pages[0].id, 'srv', 20); expect(nb.pages[0].dirty).toBe(false);
  });
  it('deleting a saved page is remembered for the server; unsaved pages just vanish', () => {
    let nb = addPage(emptyNotebook(), 1); const id = nb.pages[0].id;
    expect(deletePage(nb, id).pages).toHaveLength(0);
    nb = markSaved(nb, id, 'srv', 99);
    const d = deletePage(nb, id); expect(d.pages[0].deleted).toBe(true); expect(pendingCount(d)).toBe(1);
  });
  it('merge keeps unsent local work and imports new server pages', () => {
    let nb = addPage(emptyNotebook(), 1); nb = markSaved(nb, nb.pages[0].id, 'n1', 1);
    nb = editPage(nb, nb.pages[0].id, { title: 'mine' }, 2);
    const merged = mergeRemote(nb, [row({ id: 'n1', title: 'theirs' }), row({ id: 'n2', title: 'new' }), row({ id: 'n3', kind: 'typed' })]);
    expect(merged.pages.find((p) => p.remoteId === 'n1')!.title).toBe('mine');
    expect(merged.pages.map((p) => p.remoteId)).toEqual(['n1', 'n2']);
  });
  it('loadNotebook survives junk', () => {
    expect(loadNotebook('x').pages).toEqual([]);
    expect(loadNotebook({ version: 1, pages: [{ id: 'a', strokes: 'bad' }, null], current: 'zzz' }).current).toBe('a');
  });
  it('kiosk flag and pin', () => {
    const k = resolveKiosk('?kiosk=1&pin=1234', null);
    expect(k).toEqual({ on: true, pin: '1234' });
    expect(resolveKiosk('', k)).toEqual(k);
    expect(resolveKiosk('?kiosk=1&pin=ab', null).pin).toBeNull();
    expect(resolveKiosk('?kiosk=0', k).on).toBe(false);
    expect(pinOk(k, '1234')).toBe(true); expect(pinOk(k, '0000')).toBe(false);
  });
});
