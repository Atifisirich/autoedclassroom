import { describe, expect, it } from 'vitest';
import { bestTextbookCitation, withTextbook } from './textbook.ts';

const chunks = [
  { source: 'NCERT Science 7', page: '12', content: 'Plants make food by photosynthesis. Chlorophyll absorbs sunlight in the leaves.' },
  { source: 'NCERT Science 7', page: '30', content: 'Acids turn blue litmus red.' },
];
describe('textbook citations', () => {
  it('cites the matching page', () => {
    const c = bestTextbookCitation(chunks, 'How do plants make food using sunlight?');
    expect(c?.type).toBe('textbook'); expect(c?.label).toContain('page 12');
  });
  it('ignores weak matches and flagged answers', () => {
    expect(bestTextbookCitation(chunks, 'what is the capital of france')).toBeNull();
    const a = { answer: 'x', citations: [], confidence: 0.2, flagged: true, provider: 'local' };
    expect(withTextbook(a, chunks, 'plants make food sunlight')).toBe(a);
  });
});
