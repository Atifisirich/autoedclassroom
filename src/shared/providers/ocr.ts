// Handwriting reader built on a vision-capable LLM (needs a Gemini or Anthropic key). There is no local OCR in
// this module: with no key, students type their working or the teacher marks from the photo.
// The lines it returns go straight into `answersFromOcr` → `gradeQuestion`.
import type { LLMProvider, OCRProvider } from '../types.ts';
import { safetyCheck } from '../safety.ts';

export const OCR_SYSTEM = [
  "You read a photo of a school student's handwritten maths working.",
  'Transcribe the handwritten maths lines, one per line, exactly as written — including mistakes. Do not correct, complete or solve anything.',
  'Use plain text: x^2 for powers, / for fractions (3/4), * or × for multiplication, = for equals. Keep units and the ₹ sign.',
  'Skip crossed-out work, doodles and anything that is not part of the working. If a line cannot be read, write [unclear] for that line.',
  'Reply with JSON only: {"lines": string[], "confidence": number between 0 and 1}.',
].join('\n');
export const OCR_PROMPT = 'Transcribe the handwritten maths lines, one per line.';

export interface OcrUsage { model: string; inputTokens: number; outputTokens: number; costInr: number }

export class VisionOCR implements OCRProvider {
  readonly name: string;
  /** Tokens and cost of the most recent read (for record_usage). */
  lastUsage: OcrUsage | null = null;
  constructor(private llm: LLMProvider) { this.name = `vision:${llm.name}`; }
  async read(imageDataUrl: string): Promise<{ lines: string[]; confidence: number }> {
    if (typeof imageDataUrl !== 'string' || imageDataUrl.length < 32) return { lines: [], confidence: 0 };
    const res = await this.llm.complete({ system: OCR_SYSTEM, prompt: OCR_PROMPT, json: true, maxTokens: 1200, images: [imageDataUrl] });
    this.lastUsage = { model: this.llm.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens, costInr: res.costInr };
    return parseOcrReply(res.text);
  }
}

/** Reads the model's reply (JSON preferred; plain lines accepted) and removes anything unsafe or unreadable. */
export function parseOcrReply(text: string): { lines: string[]; confidence: number } {
  const s = String(text ?? '');
  let lines: string[] | null = null; let confidence = 0.6;
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      const j = JSON.parse(s.slice(a, b + 1));
      if (Array.isArray(j?.lines)) { lines = j.lines.map((l: unknown) => String(l ?? '')); if (typeof j.confidence === 'number' && Number.isFinite(j.confidence)) confidence = Math.max(0, Math.min(1, j.confidence)); }
    } catch { /* fall through to plain lines */ }
  }
  if (!lines) lines = s.replace(/```[a-z]*|```/gi, '').split('\n').map((l) => l.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, ''));
  const kept: string[] = []; let unclear = 0;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (/\[unclear\]/i.test(line)) { unclear++; continue; }
    const check = safetyCheck(line);
    if (!check.ok) { unclear++; continue; }
    kept.push(line);
  }
  if (!kept.length) return { lines: [], confidence: 0 };
  if (unclear) confidence = Math.min(confidence, Math.max(0.2, 0.9 - 0.2 * unclear));
  return { lines: kept, confidence: Math.round(confidence * 100) / 100 };
}
