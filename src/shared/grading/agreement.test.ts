import { describe, expect, it } from 'vitest';
import { gradeQuestion } from './grade.ts';
import { GRADING_TESTSET, TESTSET_TEMPLATES } from './testset.ts';

describe('grader vs teacher marks (200 labelled answers)', () => {
  it('has 200 items from 25 templates, each with its own teacher label', () => {
    expect(GRADING_TESTSET.length).toBe(200);
    expect(TESTSET_TEMPLATES).toBe(25);
    expect(new Set(GRADING_TESTSET.map((i) => i.id)).size).toBe(200);
    for (const i of GRADING_TESTSET) { expect(i.teacherMarks).toBeGreaterThanOrEqual(0); expect(i.teacherMarks).toBeLessThanOrEqual(i.q.marks); }
  });

  it('agrees exactly with the teacher on at least 90% of answers', () => {
    const misses: string[] = [];
    const byKind = new Map<string, { n: number; ok: number }>();
    for (const item of GRADING_TESTSET) {
      const r = gradeQuestion(item.q, item.answer);
      const ok = Math.abs(r.marks - item.teacherMarks) < 1e-9;
      const k = byKind.get(item.kind) ?? { n: 0, ok: 0 }; k.n++; if (ok) k.ok++; byKind.set(item.kind, k);
      if (!ok) misses.push(`${item.id}: teacher ${item.teacherMarks}, grader ${r.marks}/${item.q.marks} — ${r.feedback}`);
    }
    const agreement = (100 * (GRADING_TESTSET.length - misses.length)) / GRADING_TESTSET.length;
    console.log(`Grading agreement (exact marks): ${agreement.toFixed(1)}% (${GRADING_TESTSET.length - misses.length}/${GRADING_TESTSET.length})`);
    console.log([...byKind].map(([k, v]) => `  ${k}: ${v.ok}/${v.n}`).join('\n'));
    if (misses.length) console.log('Disagreements:\n' + misses.map((m) => '  ' + m).join('\n'));
    expect(agreement).toBeGreaterThanOrEqual(90);
  });

  it('never gives full marks to an answer the teacher marked wrong, or zero to one marked fully right', () => {
    for (const item of GRADING_TESTSET) {
      const r = gradeQuestion(item.q, item.answer);
      if (item.teacherMarks === 0) expect(r.marks, item.id).toBeLessThan(item.q.marks);
      if (item.teacherMarks === item.q.marks) expect(r.marks, item.id).toBeGreaterThan(0);
    }
  });
});
