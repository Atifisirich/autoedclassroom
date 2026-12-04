// The notebook replacement: class recaps arrive by themselves; students add typed, handwritten and voice notes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type NoteRow } from '../../lib/api';
import { getSTT } from '../../speech';
import { Empty, ErrorNote, Loading, Page, fmtDate, useAction, useLoad } from '../../ui/kit';
import { InkCanvas, InkView, type Stroke } from '../../ink/InkCanvas';
import { sanitiseStrokes } from '../../ink/strokes';
import { NoStudent, useStudent } from './common';
import { VOICE_NOTE_MAX_BYTES, bulletPoints, dataUrlBytes, flashcards, mindMapLayout } from './helpers';
import { tr, type Lang } from './strings';

type TidyMode = 'clean' | 'mindmap' | 'flashcards' | 'summary';
const PAGE_RATIO = 0.7; // handwritten pages keep one shape so ink looks the same on every screen
const KIND_LABEL: Record<NoteRow['kind'], string> = { auto: 'Class recap', hand: 'Handwritten', typed: 'Typed', voice: 'Voice', tidy: 'Tidied by AI' };
type Editor = { kind: 'typed' | 'hand' | 'voice'; id?: string; title: string; subject: string; text: string; strokes: Stroke[]; audio: string | null; parentId?: string };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null); const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const m = () => setW(el.clientWidth); m();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(m) : null; ro?.observe(el);
    window.addEventListener('resize', m);
    return () => { ro?.disconnect(); window.removeEventListener('resize', m); };
  }, []);
  return [ref, w] as const;
}

function tidyMode(content: any): TidyMode {
  if (content?.mode === 'clean' || content?.mode === 'mindmap' || content?.mode === 'flashcards' || content?.mode === 'summary') return content.mode;
  if (Array.isArray(content?.cards) || Array.isArray(content?.flashcards)) return 'flashcards';
  if (Array.isArray(content?.nodes)) return 'mindmap';
  if (bulletPoints(content).length) return 'summary';
  return 'clean';
}

function FlipCard({ front, back }: { front: string; back: string }) {
  const [flip, setFlip] = useState(false);
  return (
    <button type="button" className={`notes-flash ${flip ? 'flip' : ''}`} onClick={() => setFlip((f) => !f)} aria-label={flip ? `Answer: ${back}. Tap to see the question.` : `Question: ${front}. Tap to see the answer.`}>
      <div className="notes-flash-in"><div className="notes-flash-face">{front}</div><div className="notes-flash-face back">{back}</div></div>
    </button>
  );
}

function MindMap({ content }: { content: any }) {
  const W = 640; const H = 420;
  const nodes = useMemo(() => mindMapLayout(content, W, H), [content]);
  if (nodes.length <= 1) return <Empty>The mind map came back empty. Try again with a longer note.</Empty>;
  const wrap = (t: string, n = 16) => { const out: string[] = []; let line = ''; for (const w of t.split(/\s+/)) { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); } if (line) out.push(line); return out.slice(0, 3); };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: 720, display: 'block' }} role="img" aria-label={`Mind map: ${nodes[0].label}`}>
      {nodes.map((n, i) => (n.parent == null ? null : <line key={`l${i}`} x1={nodes[n.parent].x} y1={nodes[n.parent].y} x2={n.x} y2={n.y} stroke={n.depth === 1 ? '#2f6fed' : '#b9c4d2'} strokeWidth={n.depth === 1 ? 2.5 : 1.5} />))}
      {nodes.map((n, i) => {
        const lines = wrap(n.label, n.depth === 0 ? 18 : 16);
        const rx = n.depth === 0 ? 78 : n.depth === 1 ? 64 : 54; const ry = (n.depth === 0 ? 20 : 14) + lines.length * 8;
        return (
          <g key={i}>
            <ellipse cx={n.x} cy={n.y} rx={rx} ry={ry} fill={n.depth === 0 ? '#0f2a4a' : n.depth === 1 ? '#e8f0ff' : '#fff'} stroke={n.depth === 2 ? '#cfd6de' : '#2f6fed'} strokeWidth={1.5} />
            <text x={n.x} y={n.y - (lines.length - 1) * 7} textAnchor="middle" dominantBaseline="middle" fontSize={n.depth === 0 ? 15 : n.depth === 1 ? 13 : 11.5} fontWeight={n.depth === 2 ? 500 : 700} fill={n.depth === 0 ? '#fff' : '#1b2430'}>
              {lines.map((ln, j) => <tspan key={j} x={n.x} dy={j === 0 ? 0 : 14}>{ln}</tspan>)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function TidyResult({ content }: { content: any }) {
  const mode = tidyMode(content);
  if (mode === 'flashcards') {
    const cards = flashcards(content);
    return cards.length ? <div><div className="small muted" style={{ marginBottom: 8 }}>Tap a card to turn it over.</div><div className="grid auto">{cards.map((c, i) => <FlipCard key={i} {...c} />)}</div></div> : <Empty>No flashcards could be made from this note.</Empty>;
  }
  if (mode === 'mindmap') return <MindMap content={content} />;
  const points = bulletPoints(content);
  const text = typeof content?.text === 'string' ? content.text : '';
  return (
    <div>
      {text && <div className="notes-typed" style={{ marginBottom: points.length ? 12 : 0 }}>{text}</div>}
      {points.length > 0 && <ul className="notes-recap">{points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {!text && !points.length && <Empty>Nothing came back for this note.</Empty>}
    </div>
  );
}

function NoteBody({ note }: { note: NoteRow }) {
  const c = note.content ?? {};
  if (note.kind === 'auto') {
    const points = bulletPoints(c);
    return points.length ? <ul className="notes-recap">{points.map((p, i) => <li key={i}>{p}</li>)}</ul> : <div className="muted">The recap for this period is still being prepared.</div>;
  }
  if (note.kind === 'hand') return <InkView strokes={c.strokes} ratio={Number(c.ratio) > 0 ? Number(c.ratio) : PAGE_RATIO} background="ruled" />;
  if (note.kind === 'voice') {
    return (
      <div className="col">
        {typeof c.audio === 'string' && c.audio.startsWith('data:audio') ? <audio controls src={c.audio} style={{ width: '100%' }} /> : <div className="muted small">The recording was too long to keep, so only the words were saved.</div>}
        {c.transcript && <div className="notes-typed">{c.transcript}</div>}
      </div>
    );
  }
  if (note.kind === 'tidy') return <TidyResult content={c} />;
  return <div className="notes-typed">{typeof c.text === 'string' ? c.text : note.text_index}</div>;
}

function VoiceRecorder({ value, onChange, lang, transcript, onTranscript }: { value: string | null; onChange: (a: string | null) => void; lang: Lang; transcript: string; onTranscript: (t: string) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const [listening, setListening] = useState<{ stop(): void } | null>(null);
  const stt = useMemo(() => { try { const p = getSTT(); return p.available() ? p : null; } catch { return null; } }, []);
  useEffect(() => { if (!rec) return; const id = window.setInterval(() => setSecs((x) => x + 1), 1000); return () => window.clearInterval(id); }, [rec]);
  useEffect(() => { if (rec && secs >= 60) rec.stop(); }, [rec, secs]);
  useEffect(() => () => { try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* gone */ } }, [rec]);

  const start = async () => {
    setMsg(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) { setMsg('This tablet cannot record sound. You can still type or write your note.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 16000 });
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); setRec(null);
        const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
        const fr = new FileReader();
        fr.onload = () => {
          const url = String(fr.result);
          if (dataUrlBytes(url) < VOICE_NOTE_MAX_BYTES) { onChange(url); setMsg(null); }
          else { onChange(null); setMsg('That recording is too big to keep. Try a shorter one (under about a minute), or save just the words.'); }
        };
        fr.readAsDataURL(blob);
      };
      setSecs(0); r.start(); setRec(r);
    } catch { setMsg('The microphone is switched off for this app. Ask your teacher to allow it, or type your note instead.'); }
  };
  const dictate = () => {
    if (!stt) return;
    if (listening) { listening.stop(); return; }
    try {
      const h = stt.listen({ lang });
      setListening(h);
      h.result.then((t) => { if (t.trim()) onTranscript(`${transcript ? `${transcript} ` : ''}${t.trim()}`); }).catch(() => setMsg('Could not hear that. Try again in a quiet spot.')).finally(() => setListening(null));
    } catch { setMsg('Speech-to-text is not available right now.'); }
  };
  return (
    <div className="col">
      <div className="row wrap">
        {rec ? <button type="button" className="btn danger stu-big" onClick={() => rec.stop()}><span className="notes-rec" /> Stop ({secs}s)</button>
          : <button type="button" className="btn primary stu-big" onClick={() => void start()}>🎙 {value ? 'Record again' : 'Record'}</button>}
        {stt && !rec && <button type="button" className={`btn stu-big ${listening ? 'primary' : ''}`} onClick={dictate}>{listening ? '👂 Listening… tap to stop' : '🗣 Say it and I will write it'}</button>}
      </div>
      {value && !rec && <audio controls src={value} style={{ width: '100%' }} />}
      {msg && <div className="banner">{msg}</div>}
      <label className="field">Words (optional — these are what search can find)
        <textarea className="input stu-input" rows={3} value={transcript} onChange={(e) => onTranscript(e.target.value)} />
      </label>
      <div className="tiny muted">Recordings stop by themselves after 60 seconds.</div>
    </div>
  );
}

export default function StudentNotes() {
  const s = useStudent();
  const L = s.lang;
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(''); const [query, setQuery] = useState('');
  useEffect(() => { const id = window.setTimeout(() => setQuery(q.trim()), 350); return () => window.clearTimeout(id); }, [q]);
  const { data: notes, error, loading, reload } = useLoad(() => (s.studentId ? api.notesList(s.studentId, query || undefined) : Promise.resolve([] as NoteRow[])), [s.studentId, query]);
  const selectedId = params.get('note');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [tidy, setTidy] = useState<{ noteId: string; mode: TidyMode; content: any } | null>(null);
  const [run, busy, actErr] = useAction();
  const [pageRef, pageW] = useWidth<HTMLDivElement>();

  const groups = useMemo(() => {
    const m = new Map<string, NoteRow[]>();
    for (const n of notes ?? []) { const k = n.subject || 'My own notes'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(n); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [notes]);
  const selected = useMemo(() => (notes ?? []).find((n) => n.id === selectedId) ?? null, [notes, selectedId]);
  const linked = useMemo(() => (selected ? (notes ?? []).filter((n) => n.content?.parent_id === selected.id) : []), [notes, selected]);
  const select = (id: string | null) => { setTidy(null); setParams(id ? { note: id } : {}, { replace: true }); };

  if (!s.studentId) return <Page title="My notes"><NoStudent /></Page>;
  const studentId = s.studentId;

  const blank = (kind: Editor['kind'], from?: NoteRow): Editor => ({ kind, title: from ? `My notes: ${from.title}` : '', subject: from?.subject ?? selected?.subject ?? '', text: '', strokes: [], audio: null, parentId: from?.id });
  const edit = (n: NoteRow) => {
    if (n.kind !== 'typed' && n.kind !== 'hand' && n.kind !== 'voice') return;
    setEditor({ kind: n.kind, id: n.id, title: n.title, subject: n.subject ?? '', text: n.kind === 'voice' ? String(n.content?.transcript ?? '') : String(n.content?.text ?? ''), strokes: sanitiseStrokes(n.content?.strokes), audio: typeof n.content?.audio === 'string' ? n.content.audio : null, parentId: n.content?.parent_id });
  };
  const save = () => run(async () => {
    if (!editor) return;
    const e = editor;
    const title = e.title.trim() || (e.kind === 'hand' ? 'Handwritten note' : e.kind === 'voice' ? 'Voice note' : e.text.trim().split('\n')[0].slice(0, 60) || 'Note');
    const link = e.parentId ? { parent_id: e.parentId } : {};
    const content = e.kind === 'typed' ? { text: e.text, ...link } : e.kind === 'hand' ? { strokes: e.strokes, ratio: PAGE_RATIO, ...link } : { audio: e.audio, transcript: e.text.trim() || null, ...link };
    const id = await api.noteSave({ student: studentId, id: e.id, kind: e.kind, title, subject: e.subject.trim() || null, content, text: e.kind === 'hand' ? '' : e.text });
    setEditor(null); await reload(); select(id);
  });
  const remove = (n: NoteRow) => { if (window.confirm(`Delete "${n.title}"? This cannot be undone.`)) void run(async () => { await api.noteDelete(n.id); select(null); await reload(); }); };
  const doTidy = (n: NoteRow, mode: TidyMode) => run(async () => { const r = await api.tidyNote({ note_id: n.id, mode }); setTidy({ noteId: n.id, mode, content: { mode, ...r.content } }); void reload(); });
  const canSave = editor ? (editor.kind === 'typed' ? editor.text.trim().length > 0 : editor.kind === 'hand' ? editor.strokes.length > 0 : !!editor.audio || editor.text.trim().length > 0) : false;

  return (
    <Page title={tr('notes.title', L)} sub="Class recaps appear here by themselves after every period."
      actions={<>
        <button className="btn stu-big" onClick={() => setEditor(blank('typed'))}>⌨️ {tr('notes.new.typed', L)}</button>
        <button className="btn stu-big" onClick={() => setEditor(blank('hand'))}>✏️ {tr('notes.new.hand', L)}</button>
        <button className="btn stu-big" onClick={() => setEditor(blank('voice'))}>🎙 {tr('notes.new.voice', L)}</button>
      </>}>
      <ErrorNote error={error ?? actErr} />
      <div className="notes-layout">
        <div className="col">
          <input className="input stu-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('notes.search', L)} aria-label={tr('notes.search', L)} />
          <div className="tiny muted">{tr('notes.search.hint', L)}</div>
          {loading && !notes ? <Loading what="Opening your notebook" /> : groups.length === 0 ? <Empty>{query ? `Nothing found for "${query}".` : tr('home.notes.none', L)}</Empty> : groups.map(([subject, list]) => (
            <div key={subject} className="col gap-sm">
              <h3 style={{ marginTop: 6 }}>{subject}</h3>
              {list.map((n) => (
                <button key={n.id} className={`notes-item ${n.id === selectedId ? 'on' : ''}`} onClick={() => select(n.id)}>
                  <span className="bold">{n.title}</span>
                  <span className="small muted">{KIND_LABEL[n.kind] ?? n.kind} · {fmtDate(n.created_at)}{n.teacher_remark ? ' · ⭐ teacher note' : ''}</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="col">
          {!selected ? <div className="card"><Empty>Choose a note on the left, or start a new one.</Empty></div> : (
            <>
              <div className="notes-page">
                {selected.teacher_remark && <div className="notes-stamp" role="note"><small>From your teacher{selected.stamped_at ? ` · ${fmtDate(selected.stamped_at)}` : ''}</small>{selected.teacher_remark}</div>}
                <div className="small muted">{selected.subject ?? 'My own notes'} · {KIND_LABEL[selected.kind]} · {fmtDate(selected.created_at)}</div>
                <h2 style={{ fontSize: 22, margin: '4px 0 14px', paddingRight: selected.teacher_remark ? 250 : 0 }}>{selected.title}</h2>
                <NoteBody note={selected} />
                {selected.kind === 'typed' && selected.content?.snapshot?.script_id && s.sectionId && (
                  <div style={{ marginTop: 12 }}><Link className="btn" to={`/parent/replay/${s.sectionId}/${selected.content.snapshot.script_id}`}>▶ {tr('notes.replay', L)}</Link></div>
                )}
              </div>
              <div className="row wrap">
                {selected.kind === 'auto' && selected.content?.script_id && s.sectionId && <Link className="btn primary stu-big" to={`/parent/replay/${s.sectionId}/${selected.content.script_id}`}>▶ {tr('notes.replay', L)}</Link>}
                {selected.kind === 'auto' && <button className="btn stu-big" onClick={() => setEditor(blank('hand', selected))}>✏️ {tr('notes.ontop', L)}</button>}
                {(selected.kind === 'typed' || selected.kind === 'hand' || selected.kind === 'voice') && <button className="btn stu-big" onClick={() => edit(selected)}>{tr('edit', L)}</button>}
                {selected.kind !== 'auto' && <button className="btn ghost stu-big" disabled={busy} onClick={() => remove(selected)}>{tr('delete', L)}</button>}
              </div>
              {linked.length > 0 && (
                <div className="card"><h3>My notes on top of this recap</h3>
                  <div className="col">{linked.map((n) => <div key={n.id}><button className="btn sm" onClick={() => select(n.id)}>{n.title}</button>{n.kind === 'hand' && <InkView strokes={n.content?.strokes} ratio={Number(n.content?.ratio) > 0 ? Number(n.content.ratio) : PAGE_RATIO} background="ruled" style={{ marginTop: 6 }} />}</div>)}</div>
                </div>
              )}
              {selected.kind !== 'tidy' && (
                <div className="card">
                  <h3>✨ AI tidy-up</h3>
                  <div className="row wrap">
                    {(['clean', 'mindmap', 'flashcards', 'summary'] as TidyMode[]).map((m) => <button key={m} className="btn stu-big" disabled={busy} onClick={() => void doTidy(selected, m)}>{tr(`tidy.${m}`, L)}</button>)}
                  </div>
                  {busy && <div className="muted small" style={{ marginTop: 8 }}>Working on it…</div>}
                  {tidy && tidy.noteId === selected.id && <div style={{ marginTop: 14 }}><h3>{tr(`tidy.${tidy.mode}`, L)}</h3><TidyResult content={tidy.content} /><div className="tiny muted" style={{ marginTop: 8 }}>Saved in your notebook as a new note. Made by AI from your note — check it against your textbook.</div></div>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {editor && (() => {
        const inkW = Math.max(280, Math.min(pageW || 560, Math.round((window.innerHeight * 0.58) / PAGE_RATIO)));
        return (
          <div className="modal-back">
            <div className="modal notes-sheet" role="dialog" aria-label="Note editor">
              <h2>{editor.id ? 'Edit note' : editor.kind === 'typed' ? tr('notes.new.typed', L) : editor.kind === 'hand' ? tr('notes.new.hand', L) : tr('notes.new.voice', L)}</h2>
              <div className="col" ref={pageRef}>
                <div className="grid c2">
                  <label className="field">Title<input className="input stu-input" value={editor.title} onChange={(e) => setEditor({ ...editor, title: e.target.value })} /></label>
                  <label className="field">Subject<input className="input stu-input" value={editor.subject} onChange={(e) => setEditor({ ...editor, subject: e.target.value })} placeholder="e.g. Maths" /></label>
                </div>
                {editor.kind === 'typed' && <textarea className="input stu-input" rows={10} autoFocus value={editor.text} onChange={(e) => setEditor({ ...editor, text: e.target.value })} placeholder="Write your note here…" />}
                {editor.kind === 'hand' && <div style={{ width: inkW, maxWidth: '100%', margin: '0 auto' }}><InkCanvas value={editor.strokes} onChange={(strokes) => setEditor((ed) => (ed ? { ...ed, strokes } : ed))} height={Math.round(inkW * PAGE_RATIO)} background="ruled" label="Handwritten note" /></div>}
                {editor.kind === 'voice' && <VoiceRecorder value={editor.audio} onChange={(audio) => setEditor((ed) => (ed ? { ...ed, audio } : ed))} lang={L} transcript={editor.text} onTranscript={(text) => setEditor((ed) => (ed ? { ...ed, text } : ed))} />}
                <ErrorNote error={actErr} />
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn stu-big" onClick={() => setEditor(null)}>{tr('cancel', L)}</button>
                  <button className="btn primary stu-big" disabled={!canSave || busy} onClick={() => void save()}>{busy ? 'Saving…' : tr('save', L)}</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </Page>
  );
}
