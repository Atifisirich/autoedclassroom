// Textbook-page citations from classroom.textbook_chunks. A chunk is only used when it clearly matches the question,
// and it only ADDS a page reference to an answer the lesson already supports; it never rescues a flagged answer.
import type { AgentAnswer, Citation } from '../types.ts';
import { stem, tokenize } from './answer.ts';

export interface TextbookChunk { id?: string; source: string; page?: string | null; content: string }

export const TEXTBOOK_MIN_COVERAGE = 0.6;

export function bestTextbookCitation(chunks: TextbookChunk[], question: string): Citation | null {
  const q = [...new Set(tokenize(question).map(stem))].filter(Boolean);
  if (q.length < 2 || !chunks?.length) return null;
  let best: { c: TextbookChunk; cov: number; hits: number } | null = null;
  for (const c of chunks) {
    const have = new Set(tokenize(c.content).map(stem));
    const hits = q.filter((w) => have.has(w)).length;
    const cov = hits / q.length;
    if (cov >= TEXTBOOK_MIN_COVERAGE && (!best || cov > best.cov || (cov === best.cov && hits > best.hits))) best = { c, cov, hits };
  }
  if (!best) return null;
  const sents = best.c.content.split(/(?<=[.!?])\s+/).filter(Boolean);
  const sc = (s: string) => { const h = new Set(tokenize(s).map(stem)); return q.filter((w) => h.has(w)).length; };
  const quote = [...sents].sort((a, b) => sc(b) - sc(a))[0] ?? best.c.content;
  const page = best.c.page ? `, page ${best.c.page}` : '';
  return { type: 'textbook', ref: `${best.c.source}${best.c.page ? `#${best.c.page}` : ''}`, label: `${best.c.source}${page}`, quote: quote.slice(0, 240) };
}

/** Adds the best textbook page to an unflagged answer (at most one extra citation). */
export function withTextbook(a: AgentAnswer, chunks: TextbookChunk[], question: string): AgentAnswer {
  if (a.flagged || !chunks?.length) return a;
  const c = bestTextbookCitation(chunks, question);
  return c ? { ...a, citations: [...a.citations, c] } : a;
}
