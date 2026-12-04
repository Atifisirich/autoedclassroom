// Speech to text through the browser (Web Speech API): voice doubts on the board, spoken notes on the mentor's phone.
import type { STTProvider } from '../shared/types';
import { LANG_TAG } from './wordmap';

export function getSTT(): STTProvider {
  const Ctor: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : null;
  return {
    name: 'web-speech',
    available: () => !!Ctor,
    listen({ lang, onPartial }) {
      if (!Ctor) return { result: Promise.resolve(''), stop() { /* nothing to stop */ } };
      const rec = new Ctor();
      rec.lang = LANG_TAG[lang];
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '', interim = '';
      let settled = false;
      let resolve!: (t: string) => void;
      const result = new Promise<string>((r) => { resolve = r; });
      const settle = () => { if (settled) return; settled = true; clearTimeout(guard); resolve((finalText || interim).trim()); };
      rec.onresult = (e: any) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript + ' '; else interim += r[0].transcript;
        }
        onPartial?.((finalText + interim).trim());
      };
      rec.onerror = settle;
      rec.onend = settle;
      const guard = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } settle(); }, 20000);
      try { rec.start(); } catch { settle(); }
      return { result, stop() { try { rec.stop(); } catch { /* ignore */ } setTimeout(settle, 600); } };
    },
  };
}
