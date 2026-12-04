// Note tidying with no vendor keys: rules only, and only the student's own words — nothing is added.
//  clean      → bullets, de-duplicated, tidied punctuation
//  summary    → at most 8 bullets (the most informative lines, in their original order)
//  flashcards → {q, a} cards from "X is Y", "X: Y", "X = Y", "X means Y" lines
//  mindmap    → {title, nodes: [{label, children: [label]}]}
// Pure TypeScript — runs in the browser, in tests and in Deno.

export type TidyMode = 'clean' | 'summary' | 'flashcards' | 'mindmap';
export interface Flashcard { q: string; a: string }
export interface MindMap { title: string; nodes: { label: string; children: string[] }[] }
export type TidyResult =
  | { mode: 'clean'; points: string[]; text: string }
  | { mode: 'summary'; points: string[] }
  | { mode: 'flashcards'; cards: Flashcard[] }
  | { mode: 'mindmap'; title: string; nodes: MindMap['nodes'] };

const BULLET = /^\s*(?:[-–—•*·▪◦●○>»]+|\(?\d{1,2}[.)]|\(?[a-hA-H][.)]|\[[ xX]?\])\s+/;
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const STOP = new Set('a an the and or but of to in on at by for from with is are was were be been it its this that these those as so if then we you they he she i our your their not no do does did has have had can will'.split(' '));

function isHeading(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^#{1,6}\s+\S/.test(s)) return true;
  if (BULLET.test(raw)) return false;
  if (/^[^:]{2,60}:\s*$/.test(s)) return true; // "Types of fractions:"
  if (s.length <= 48 && /^[\p{Lu}\d\s&/'’()-]+$/u.test(s) && /\p{Lu}/u.test(s)) return true; // ALL CAPS
  return false;
}
const headingText = (raw: string) => cap(raw.trim().replace(/^#{1,6}\s+/, '').replace(/[:：]\s*$/, '').replace(/\*\*|__/g, '').trim());

/** Splits a note into tidy single-idea lines. */
export function noteLines(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    let s = raw.replace(BULLET, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (isHeading(raw)) { out.push(headingText(raw)); continue; }
    // a long run-on line becomes one line per sentence
    const parts = s.length > 140 ? s.split(/(?<=[.!?।])\s+(?=[\p{Lu}\p{Lo}\d])/u) : [s];
    for (let p of parts) {
      p = p.replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?=[^\s\d])/g, '$1 ').replace(/[;,]+$/, '').trim();
      if (p) out.push(cap(p));
    }
  }
  return out;
}
function dedupe(lines: string[]): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const l of lines) { const k = key(l); if (!k || seen.has(k)) continue; seen.add(k); out.push(l); }
  return out;
}

function cleanPoints(text: string): string[] { return dedupe(noteLines(text)); }

function summaryPoints(text: string, max = 8): string[] {
  const lines = dedupe(String(text ?? '').replace(/\r/g, '').split('\n').filter((l) => l.trim() && !isHeading(l)).flatMap((l) => noteLines(l)));
  if (lines.length <= max) return lines;
  const freq = new Map<string, number>();
  const toks = (l: string) => key(l).split(' ').filter((w) => w.length > 2 && !STOP.has(w));
  for (const l of lines) for (const w of new Set(toks(l))) freq.set(w, (freq.get(w) ?? 0) + 1);
  const scored = lines.map((l, i) => {
    const ws = toks(l);
    const centrality = ws.reduce((s, w) => s + ((freq.get(w) ?? 0) > 1 ? freq.get(w)! : 0), 0) / Math.sqrt(ws.length || 1);
    const defines = /\b(is|are|means|called|=|:)\b|[:=]/.test(l) ? 1.5 : 0;
    const hasNumber = /\d/.test(l) ? 0.5 : 0;
    const length = ws.length < 3 ? -2 : ws.length > 28 ? -1 : 0;
    return { l, i, score: centrality + defines + hasNumber + length + (i === 0 ? 1 : 0) };
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i).map((x) => x.l);
}

const trimEnd = (s: string) => s.replace(/[.;,\s]+$/, '').trim();
function cardFrom(line: string): Flashcard | null {
  const s = line.trim();
  if (s.length < 5 || /\?$/.test(s)) return null;
  let m = /^([^:=]{2,70}?)\s*(?::|=|→|->|—|–|\s-\s)\s*(.{2,})$/.exec(s);
  if (m && !/^(https?|note|nb|eg|e\.g|ex|example|hw|homework|date|page)$/i.test(m[1].trim())) {
    const term = trimEnd(m[1]), def = trimEnd(m[2]);
    if (term && def && !/^\d+$/.test(term)) {
      const maths = /[\d=+×÷*/^]/.test(term) && !/\p{L}{3,}/u.test(term);
      return { q: maths ? `What is ${term}?` : /^(what|why|how|when|where|who|which)\b/i.test(term) ? `${cap(term)}?` : `What is ${lower(term)}?`, a: cap(def) };
    }
  }
  m = /^(.{2,70}?)\s+(is called|are called|is known as|are known as)\s+(.{2,})$/i.exec(s);
  if (m) { const thing = trimEnd(m[3]).replace(/^(a|an|the)\s+/i, ''); return { q: `What ${/^are/i.test(m[2]) ? 'are' : 'is'} ${lower(thing)}?`, a: cap(trimEnd(m[1])) }; }
  m = /^(.{2,60}?)\s+(means|refers to|stands for)\s+(.{2,})$/i.exec(s);
  if (m) return { q: `What does ${lower(trimEnd(m[1]))} ${/stands/i.test(m[2]) ? 'stand for' : 'mean'}?`, a: cap(trimEnd(m[3])) };
  m = /^(.{2,60}?)\s+(is|are|was|were)\s+(.{3,})$/i.exec(s);
  if (m) {
    const subject = trimEnd(m[1]);
    if (subject.split(/\s+/).length <= 7 && !/^(it|this|that|there|here|he|she|they|we|i|you|these|those)$/i.test(subject) && !/\b(if|when|because|so|but)\b/i.test(subject)) {
      return { q: `What ${m[2].toLowerCase()} ${lower(subject)}?`, a: cap(trimEnd(m[3])) };
    }
  }
  return null;
}
/** "A fraction" → "a fraction"; anything else keeps its capitals (India, LCM, pH). */
function lower(s: string): string { return /^(A|An|The)\s/.test(s) ? s[0].toLowerCase() + s.slice(1) : s; }

function flashcardsOf(text: string): Flashcard[] {
  const seen = new Set<string>(); const out: Flashcard[] = [];
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (!raw.trim() || /^#{1,6}\s/.test(raw.trim()) || /^[^:]{2,60}:\s*$/.test(raw.trim())) continue;
    const s = raw.replace(BULLET, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
    const pieces = /[:=→]/.test(s) ? [s] : s.split(/(?<=[.!?।])\s+(?=[\p{Lu}\p{Lo}\d])/u);
    for (const piece of pieces) {
      const c = cardFrom(piece);
      if (!c) continue;
      const k = key(c.q); if (seen.has(k)) continue;
      seen.add(k); out.push(c);
    }
  }
  return out.slice(0, 40);
}

function mindmapOf(text: string): MindMap {
  const rawLines = String(text ?? '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  let title = '';
  const nodes: MindMap['nodes'] = [];
  let current: MindMap['nodes'][number] | null = null;
  const short = (s: string, n = 60) => { const v = trimEnd(s); return v.length > n ? v.slice(0, n - 1).trimEnd() + '…' : v; };
  const addChild = (node: MindMap['nodes'][number], label: string) => { const v = short(label); if (v && !node.children.some((c) => key(c) === key(v)) && node.children.length < 6) node.children.push(v); };
  const hasHeadings = rawLines.slice(1).some(isHeading);
  rawLines.forEach((raw, i) => {
    const bulleted = BULLET.test(raw);
    const s = raw.replace(BULLET, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
    if (!s) return;
    if (i === 0 && !bulleted && s.length <= 80 && (isHeading(raw) || rawLines.length > 1) && !/[:=]\s*\S/.test(s)) { title = headingText(raw); return; }
    if (isHeading(raw)) { current = { label: short(headingText(raw), 40), children: [] }; nodes.push(current); return; }
    if (hasHeadings && current) { addChild(current, cap(s)); return; }
    // no headings: "Term: detail, detail" or "X is Y" lines become a branch each
    const m = /^([^:=]{2,40}?)\s*(?::|=|\s-\s|—|–)\s*(.+)$/.exec(s) ?? /^(.{2,40}?)\s+(?:is|are|means)\s+(.+)$/i.exec(s);
    if (m) {
      const node = { label: short(cap(m[1]), 40), children: [] as string[] };
      for (const part of m[2].split(/\s*[;,]\s*|\s+and\s+/)) addChild(node, cap(part));
      nodes.push(node); current = node; return;
    }
    const words = s.split(' ');
    const node = { label: short(cap(words.slice(0, 4).join(' ')), 40), children: [] as string[] };
    if (words.length > 4) addChild(node, cap(s));
    nodes.push(node); current = node;
  });
  if (!title) title = nodes.length === 1 ? nodes[0].label : 'My notes';
  // merge branches that repeat a label; keep the map readable
  const merged: MindMap['nodes'] = [];
  for (const n of nodes) {
    const same = merged.find((m) => key(m.label) === key(n.label));
    if (same) n.children.forEach((c) => addChild(same, c)); else merged.push(n);
  }
  return { title, nodes: merged.slice(0, 8) };
}

export function tidyNote(text: string, mode: 'clean'): Extract<TidyResult, { mode: 'clean' }>;
export function tidyNote(text: string, mode: 'summary'): Extract<TidyResult, { mode: 'summary' }>;
export function tidyNote(text: string, mode: 'flashcards'): Extract<TidyResult, { mode: 'flashcards' }>;
export function tidyNote(text: string, mode: 'mindmap'): Extract<TidyResult, { mode: 'mindmap' }>;
export function tidyNote(text: string, mode: TidyMode): TidyResult;
export function tidyNote(text: string, mode: TidyMode): TidyResult {
  switch (mode) {
    case 'summary': return { mode, points: summaryPoints(text) };
    case 'flashcards': return { mode, cards: flashcardsOf(text) };
    case 'mindmap': { const m = mindmapOf(text); return { mode, title: m.title, nodes: m.nodes }; }
    case 'clean':
    default: { const points = cleanPoints(text); return { mode: 'clean', points, text: points.map((p) => `• ${p}`).join('\n') }; }
  }
}
