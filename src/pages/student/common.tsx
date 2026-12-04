// Shared pieces of the student surfaces: profile + special-needs preferences, read-aloud, question inputs, mini board.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type StudentPrefs } from '../../lib/api';
import { useSession } from '../../lib/session';
import type { BoardCommandInput, Question } from '../../shared/types';
import { BoardEngine, BoardStage } from '../../board';
import { InkCanvas, type Stroke } from '../../ink/InkCanvas';
import { LANG_BCP47, LANG_NAMES, tr, useLang, type Lang } from './strings';
import type { DraftAnswer } from './helpers';
import './student.css';

export type HomeData = Awaited<ReturnType<typeof api.studentHome>>;

// One shared copy of "my day" per student so every page knows the preferences without asking again.
const homeCache = new Map<string, { at: number; p: Promise<HomeData> }>();
export function loadHome(studentId: string, fresh = false): Promise<HomeData> {
  const hit = homeCache.get(studentId);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = api.studentHome(studentId);
  homeCache.set(studentId, { at: Date.now(), p });
  p.catch(() => { if (homeCache.get(studentId)?.p === p) homeCache.delete(studentId); });
  return p;
}

export interface StudentCtx {
  studentId: string | null; sectionId: string | null; orgId: string | null; name: string;
  home: HomeData | null; prefs: StudentPrefs | null; loading: boolean; error: string | null;
  lang: Lang; setLang(l: Lang): void; reload(): Promise<void>;
}
/** Loads the student's profile and applies special-needs preferences (dyslexia-friendly font) to the page. */
export function useStudent(): StudentCtx {
  const { grant } = useSession();
  const studentId = grant?.student_id ?? null;
  const [home, setHome] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(!!studentId);
  const [error, setError] = useState<string | null>(null);
  const load = useMemo(() => async (fresh: boolean) => {
    if (!studentId) { setLoading(false); return; }
    setLoading(true); setError(null);
    try { setHome(await loadHome(studentId, fresh)); } catch (e: any) { setError(String(e?.message ?? e)); } finally { setLoading(false); }
  }, [studentId]);
  useEffect(() => { void load(false); }, [load]);
  const prefs = home?.student.prefs ?? null;
  useEffect(() => {
    if (!prefs?.dyslexia_font) return;
    document.body.classList.add('dyslexia');
    return () => { document.body.classList.remove('dyslexia'); };
  }, [prefs?.dyslexia_font]);
  const [lang, setLang] = useLang(prefs?.language);
  return {
    studentId, sectionId: home?.student.section_id ?? grant?.student_section_id ?? null, orgId: grant?.org_id ?? null,
    name: home?.student.name ?? grant?.student_name ?? '', home, prefs, loading, error, lang, setLang, reload: () => load(true),
  };
}

export function NoStudent() {
  return <div className="card">This page is for students. Sign in with a student login (or choose the student role on Home) to see it.</div>;
}

export function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div className="stu-lang" role="group" aria-label="Language">
      {(Object.keys(LANG_NAMES) as Lang[]).map((l) => <button key={l} type="button" className={`btn sm ${l === lang ? 'primary' : ''}`} aria-pressed={l === lang} onClick={() => onChange(l)}>{LANG_NAMES[l]}</button>)}
    </div>
  );
}

/** Speaks text with the tablet's built-in voice. Slower for students who need a slower pace. */
export function speakText(text: string, opts: { lang?: Lang; slow?: boolean } = {}): boolean {
  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG_BCP47[opts.lang ?? 'en']; u.rate = opts.slow ? 0.75 : 0.95;
    synth.speak(u);
    return true;
  } catch { return false; }
}
export function stopSpeaking() { try { window.speechSynthesis?.cancel(); } catch { /* nothing to stop */ } }

/** 🔊 button shown next to question text for students with the read-aloud preference. */
export function ReadAloud({ text, prefs, lang = 'en', always = false }: { text: string; prefs: StudentPrefs | null; lang?: Lang; always?: boolean }) {
  if (!always && !prefs?.read_aloud) return null;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  return <button type="button" className="btn stu-read" aria-label={tr('read', lang)} title={tr('read', lang)} onClick={() => speakText(text, { slow: !!prefs?.slow_pace })}>🔊</button>;
}

export function QuestionText({ q, n, prefs, lang, extra }: { q: Pick<Question, 'text' | 'marks'>; n?: number; prefs: StudentPrefs | null; lang?: Lang; extra?: ReactNode }) {
  return (
    <div className="stu-qtext">
      {n != null && <span className="stu-qnum">{n}</span>}
      <div className="grow"><div className="stu-qbody">{q.text}</div>{extra}</div>
      <ReadAloud text={q.text} prefs={prefs} lang={lang} />
    </div>
  );
}

export interface QuestionInputProps {
  q: Question; draft: DraftAnswer | undefined; onChange: (d: DraftAnswer) => void;
  /** Stylus working for this question. Omit `onInk` to hide the pen area (e.g. in exams). */
  ink?: Stroke[]; onInk?: (s: Stroke[]) => void;
  disabled?: boolean; lang?: Lang; inkHeight?: number;
}
/** One answer area for any question type: MCQ buttons, number / short text, long text, or line-by-line working. */
export function QuestionInput({ q, draft, onChange, ink, onInk, disabled, lang = 'en', inkHeight = 260 }: QuestionInputProps) {
  const [penOpen, setPenOpen] = useState(() => (ink?.length ?? 0) > 0);
  const d = draft ?? {};
  if (q.type === 'mcq') {
    return (
      <div className="stu-options" role="radiogroup">
        {(q.options ?? []).map((o, i) => (
          <button key={i} type="button" role="radio" aria-checked={d.text === o} disabled={disabled} className={`stu-option ${d.text === o ? 'on' : ''}`} onClick={() => onChange({ text: o })}>
            <span className="stu-option-key">{String.fromCharCode(65 + i)}</span><span>{o}</span>
          </button>
        ))}
      </div>
    );
  }
  const pen = onInk && (
    <div className="col gap-sm">
      {!penOpen
        ? <button type="button" className="btn" disabled={disabled} onClick={() => setPenOpen(true)}>✏️ {tr('answer.write', lang)}</button>
        : <InkCanvas value={ink ?? []} onChange={onInk} height={inkHeight} background={q.type === 'steps' ? 'grid' : 'ruled'} readOnly={disabled} label="Your working" />}
    </div>
  );
  if (q.type === 'steps') {
    const steps = d.steps && d.steps.length ? d.steps : [''];
    const setStep = (i: number, v: string) => onChange({ ...d, steps: steps.map((s, j) => (j === i ? v : s)) });
    return (
      <div className="col">
        <div className="col gap-sm">
          {steps.map((s, i) => (
            <div className="row" key={i}>
              <span className="stu-stepno" aria-hidden>{i + 1}</span>
              <input className="input stu-input" value={s} disabled={disabled} aria-label={`${tr('answer.step', lang)} ${i + 1}`} placeholder={`${tr('answer.step', lang)} ${i + 1}`} autoComplete="off" autoCorrect="off" spellCheck={false}
                onChange={(e) => setStep(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && i === steps.length - 1 && s.trim()) onChange({ ...d, steps: [...steps, ''] }); }} />
              {steps.length > 1 && <button type="button" className="btn ghost" disabled={disabled} aria-label={`Remove step ${i + 1}`} onClick={() => onChange({ ...d, steps: steps.filter((_, j) => j !== i) })}>✕</button>}
            </div>
          ))}
          <div><button type="button" className="btn" disabled={disabled} onClick={() => onChange({ ...d, steps: [...steps, ''] })}>{tr('answer.addstep', lang)}</button></div>
        </div>
        {pen}
        <label className="field">{tr('answer.final', lang)}
          <input className="input stu-input" value={d.final ?? ''} disabled={disabled} autoComplete="off" autoCorrect="off" spellCheck={false} onChange={(e) => onChange({ ...d, steps, final: e.target.value })} />
        </label>
      </div>
    );
  }
  if (q.type === 'long') {
    return (
      <div className="col">
        <textarea className="input stu-input" rows={6} value={d.text ?? ''} disabled={disabled} placeholder={tr('answer.type', lang)} onChange={(e) => onChange({ text: e.target.value })} />
        {pen}
      </div>
    );
  }
  return (
    <input className="input stu-input" value={d.text ?? ''} disabled={disabled} inputMode={q.type === 'numeric' ? 'decimal' : 'text'} autoComplete="off" autoCorrect="off" spellCheck={false}
      placeholder={tr('answer.type', lang)} aria-label={tr('answer.type', lang)} onChange={(e) => onChange({ text: e.target.value })} />
  );
}

/** A small board that plays the tutor's board commands ("explains on a mini board, not just text"). */
export function MiniBoard({ commands }: { commands: BoardCommandInput[] | null | undefined }) {
  const engineRef = useRef<BoardEngine | null>(null);
  const [failed, setFailed] = useState(false);
  if (!engineRef.current) { try { engineRef.current = new BoardEngine(); } catch { /* board not available */ } }
  const engine = engineRef.current;
  useEffect(() => {
    if (!engine || !Array.isArray(commands)) return;
    let ok = 0;
    try { engine.reset(); } catch { /* fresh engine */ }
    for (const cmd of commands) { try { engine.apply(cmd, { instant: true }); ok += 1; } catch { /* skip a command the board does not accept */ } }
    setFailed(commands.length > 0 && ok === 0);
  }, [engine, commands]);
  if (!engine || !Array.isArray(commands) || !commands.length || failed) return null;
  return <div className="stu-miniboard"><BoardStage engine={engine} interactive /></div>;
}

export function Celebrate({ children }: { children: ReactNode }) {
  return <div className="stu-celebrate" role="status"><span className="stu-celebrate-stars" aria-hidden>🎉 ⭐ 🎉</span><div>{children}</div></div>;
}
