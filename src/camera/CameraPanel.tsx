// Mentor-kiosk camera panel. Off by default. Starts only after the mentor presses Start, only when the school
// has allowed the mode and the students have consented. Detection runs on this device; only counts / flags are sent.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { rpc } from '../lib/supabase';
import { cameraSupported, createDetector, openCamera, type CameraHandle, type Detector } from './detector';
import {
  KIND_LABEL, REPORT_MS, SAMPLE_MS, allowedKinds, attendanceNote, attentionRatio, consentGate, lowAttention, parseHeadcount, splitRows, steadyCount, totals,
  type CameraKind, type CameraSetting, type ConsentRow, type RowReading,
} from './logic';
import './camera.css';

export interface CameraPanelProps { sessionId: string; sectionId: string; enrolled: number; setting: CameraSetting | undefined | null; offline?: boolean }

const send = (sessionId: string, kind: CameraKind, present: number, attentive: number, rows: RowReading[], student?: string, flag?: string) =>
  rpc('camera_report', { p_session: sessionId, p_kind: kind, p_present: present, p_attentive: attentive, p_rows: rows, p_student: student ?? null, p_flag: flag ?? null });

export default function CameraPanel({ sessionId, sectionId, enrolled, setting, offline }: CameraPanelProps) {
  const kinds = useMemo(() => allowedKinds(setting), [setting]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<CameraKind>(kinds[0] ?? 'attendance');
  const [consents, setConsents] = useState<ConsentRow[] | null>(null);
  const [running, setRunning] = useState(false);
  const [manual, setManual] = useState(false);
  const [msg, setMsg] = useState('');
  const [present, setPresent] = useState<number | null>(null);
  const [rows, setRows] = useState<RowReading[]>([]);
  const [tracked, setTracked] = useState<Record<string, boolean>>({}); // student attention: consenting students the mentor chose
  const [flags, setFlags] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [rowCount, setRowCount] = useState(4);

  const cam = useRef<CameraHandle | null>(null);
  const timers = useRef<number[]>([]);
  const counts = useRef<number[]>([]);
  const ratios = useRef<number[]>([]);
  const latest = useRef<{ present: number; attentive: number; rows: RowReading[] }>({ present: 0, attentive: 0, rows: [] });
  const busy = useRef(false);

  const stop = useCallback(() => {
    timers.current.forEach((t) => window.clearInterval(t)); timers.current = [];
    cam.current?.stop(); cam.current = null;
    setRunning(false);
  }, []);
  // always release the camera when the class screen goes away
  useEffect(() => stop, [stop]);
  // leaving the tab or losing the session turns it off
  useEffect(() => {
    const off = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', off);
    return () => document.removeEventListener('visibilitychange', off);
  }, [stop]);

  const loadConsents = useCallback(async () => {
    try { setConsents(await api.consentList(sectionId) as ConsentRow[]); } catch { setConsents([]); setMsg('Could not check consent. The camera stays off.'); }
  }, [sectionId]);
  useEffect(() => { if (open && !consents) void loadConsents(); }, [open, consents, loadConsents]);

  // a withdrawn consent or a changed setting stops the camera at once
  const gate = useMemo(() => consentGate(kind, setting, consents ?? []), [kind, setting, consents]);
  useEffect(() => { if (running && !gate.allowed) { stop(); setMsg(gate.reason ?? 'Camera stopped.'); } }, [running, gate, stop]);

  const report = useCallback(async (k: CameraKind) => {
    const l = latest.current;
    if (offline) return;
    try {
      if (k === 'student_attention') {
        const low = lowAttention(ratios.current);
        const ids = Object.keys(tracked).filter((id) => tracked[id]);
        // the camera cannot tell students apart; the mentor chose who is being followed, and only consenting students can be chosen
        for (const id of ids) await send(sessionId, k, l.present, l.attentive, [], id, low ? 'low_attention' : undefined);
        setFlags(low ? ids : []);
      } else {
        await send(sessionId, k, l.present, l.attentive, k === 'row_attention' ? l.rows : []);
      }
    } catch (e: any) { setMsg(e?.message ?? 'Could not save the count.'); }
  }, [sessionId, tracked, offline]);

  const start = async () => {
    setMsg('');
    if (!gate.allowed) { setMsg(gate.reason ?? 'Not allowed.'); return; }
    if (kind === 'student_attention' && !Object.values(tracked).some(Boolean)) { setMsg('Choose at least one student with consent.'); return; }
    if (!cameraSupported()) { setManual(true); setMsg('This panel has no camera access. Type the count instead.'); return; }
    const detector: Detector | null = createDetector();
    if (!detector) { setManual(true); setMsg('This panel cannot count faces by itself. Type the count instead. No camera is used.'); return; }
    try {
      cam.current = await openCamera();
    } catch { setMsg('The camera could not be opened. Check the permission, or type the count instead.'); setManual(true); return; }
    counts.current = []; ratios.current = []; setRunning(true);
    const video = cam.current.video;
    const sample = async () => {
      if (busy.current || !cam.current) return;
      busy.current = true;
      try {
        const faces = await detector.detect(video);
        const r = splitRows(faces, kind === 'row_attention' ? rowCount : 1);
        const t = totals(r);
        counts.current.push(t.present); ratios.current.push(attentionRatio(t.attentive, t.present));
        const steady = steadyCount(counts.current);
        latest.current = { present: steady, attentive: Math.min(steady, t.attentive), rows: r };
        setPresent(steady); setRows(r);
        // frame is dropped here: nothing is kept
      } catch { /* a bad frame is skipped */ } finally { busy.current = false; }
    };
    timers.current.push(window.setInterval(sample, SAMPLE_MS[kind]), window.setInterval(() => void report(kind), REPORT_MS[kind]));
    void sample();
    window.setTimeout(() => void report(kind), 8000);
  };

  const saveTyped = async () => {
    const n = parseHeadcount(typed, enrolled);
    if (n == null) { setMsg('Type a whole number that fits the class.'); return; }
    try { await send(sessionId, 'attendance', n, 0, []); setPresent(n); setMsg('Count saved.'); setTyped(''); } catch (e: any) { setMsg(e?.message ?? 'Could not save.'); }
  };

  if (!kinds.length) return null;

  return (
    <div className="cam" data-on={running}>
      {running && (
        <div className="cam-live" role="status">
          <span className="cam-dot" aria-hidden />
          <b>Camera is ON</b>
          <span className="cam-small">{KIND_LABEL[kind]} · counting only, no pictures kept</span>
          <button className="cam-stop" onClick={() => { stop(); setMsg('Camera stopped.'); }}>Stop camera</button>
        </div>
      )}
      {!running && !open && <button className="cam-open" onClick={() => setOpen(true)} aria-label="Classroom camera options">Camera: off</button>}
      {open && !running && (
        <div className="cam-card">
          <div className="cam-head"><b>Classroom camera</b><button className="cam-x" onClick={() => setOpen(false)} aria-label="Close">✕</button></div>
          <div className="cam-small">Off unless you start it. The picture is checked on this device and thrown away; only numbers are saved.</div>
          <div className="cam-tabs">{kinds.map((k) => <button key={k} className={k === kind ? 'on' : ''} onClick={() => { setKind(k); setMsg(''); }}>{KIND_LABEL[k]}</button>)}</div>
          {!consents && <div className="cam-small">Checking consent…</div>}
          {consents && !gate.allowed && <div className="cam-warn">{gate.reason}{gate.missing.length > 0 && kind !== 'student_attention' && <div className="cam-small">Waiting for: {gate.missing.slice(0, 6).join(', ')}{gate.missing.length > 6 ? ` and ${gate.missing.length - 6} more` : ''}</div>}</div>}
          {kind === 'row_attention' && <label className="cam-small">Rows in the room <input type="number" min={1} max={10} value={rowCount} onChange={(e) => setRowCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} /></label>}
          {kind === 'student_attention' && consents && (
            <div className="cam-list" aria-label="Students who have consented">
              <div className="cam-small">Only students with consent can be followed. Choose who is in view.</div>
              {gate.consenting.map((s) => <label key={s.student_id}><input type="checkbox" checked={!!tracked[s.student_id]} onChange={(e) => setTracked((t) => ({ ...t, [s.student_id]: e.target.checked }))} /> {s.name}</label>)}
            </div>
          )}
          <button className="cam-start" disabled={!consents || !gate.allowed || !!offline} onClick={() => void start()}>{offline ? 'Needs internet to save counts' : 'Start camera'}</button>
          {manual && kind === 'attendance' && (
            <div className="cam-row"><input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" placeholder="How many are here?" /><button onClick={() => void saveTyped()}>Save count</button></div>
          )}
          {msg && <div className="cam-msg">{msg}</div>}
        </div>
      )}
      {running && present != null && (
        <div className="cam-result">
          {kind === 'attendance' && <div>{attendanceNote(present, enrolled)}</div>}
          {kind === 'row_attention' && <div>{rows.map((r) => <div key={r.row} className="cam-small">Row {r.row}: {r.attentive} of {r.present} looking this way</div>)}</div>}
          {kind === 'student_attention' && <div>{flags.length ? 'A student may need a check-in. See the mentor note.' : 'Everyone followed is looking this way.'}</div>}
        </div>
      )}
      {running && msg && <div className="cam-msg">{msg}</div>}
    </div>
  );
}
