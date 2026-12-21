// Exam wizard: classes + chapters + marks + difficulty/Bloom mix + time -> a draft paper (bank first, AI for gaps, three variants) -> saved for review.
import { useMemo, useState } from 'react';
import { api, type SectionInfo } from '../../lib/api';
import { BLOOMS, DEFAULT_BLOOM, DEFAULT_DIFFICULTY, LEVELS, type Bloom, type Level } from '../../shared/plan/exam';
import type { ExamGenerateResult } from '../../shared/plan/api-types';
import { ErrorNote, Modal, useAction, useLoad } from '../../ui/kit';
import { localToIso } from '../staff/lib';
import { SUBJECTS, TERMS, addMinutesIso, normaliseMix } from './lib';

const BLOOM_LABEL: Record<Bloom, string> = { remember: 'Remember', understand: 'Understand', apply: 'Apply', analyse: 'Analyse', evaluate: 'Evaluate', create: 'Create' };
const LEVEL_LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const hours = (n: number) => n * 3_600_000;

export default function ExamWizard({ sections, onClose, onDone }: { sections: SectionInfo[]; onClose: () => void; onDone: (ids: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [subject, setSubject] = useState(SUBJECTS[0]); const [term, setTerm] = useState(TERMS[0]);
  const [nodes, setNodes] = useState<string[]>([]);
  const [total, setTotal] = useState(40); const [duration, setDuration] = useState(60); const [title, setTitle] = useState('');
  const [diff, setDiff] = useState<Record<Level, number>>({ ...DEFAULT_DIFFICULTY }); const [bloom, setBloom] = useState<Record<Bloom, number>>({ ...DEFAULT_BLOOM });
  const [starts, setStarts] = useState('');
  const [relOverride, setRelOverride] = useState(''); const [resOverride, setResOverride] = useState('');
  const [result, setResult] = useState<ExamGenerateResult | null>(null);
  const [run, busy, error] = useAction();

  const first = sections.find((s) => s.section_id === picked[0]);
  const allowed = first ? sections.filter((s) => s.grade === first.grade && s.board === first.board) : sections;
  const chapters = useLoad(() => (first ? api.syllabus({ board: first.board, grade: first.grade, subject }).then((r) => r.filter((n) => n.kind === 'chapter')) : Promise.resolve([])), [first?.grade, first?.board, subject]);

  const startIso = localToIso(starts);
  const endIso = startIso ? addMinutesIso(startIso, duration + 10) : undefined;
  const relIso = localToIso(relOverride) ?? (startIso ? new Date(new Date(startIso).getTime() - hours(72)).toISOString() : undefined);
  const resIso = localToIso(resOverride) ?? (endIso ? new Date(new Date(endIso).getTime() + hours(48)).toISOString() : undefined);
  const form = useMemo(() => ({ section_ids: picked, node_ids: nodes, total_marks: total, difficulty: normaliseMix(diff), bloom: normaliseMix(bloom), duration_min: duration, title: title.trim() || `${subject} ${term}`, term, starts_at: startIso ?? null, ends_at: endIso ?? null, release_at: relIso ?? null, results_release_at: resIso ?? null }),
    [picked, nodes, total, diff, bloom, duration, title, subject, term, startIso, endIso, relIso, resIso]);
  const ready = picked.length > 0 && nodes.length > 0 && total > 0;

  const draft = () => run(async () => { setResult(null); setResult(await api.examGenerate({ ...form })); });
  const save = () => run(async () => {
    if (!result) return;
    const ids = await api.examWizardSave({
      section_ids: picked, subject, title: form.title, term, duration_min: duration, starts_at: form.starts_at, ends_at: form.ends_at, release_at: form.release_at, results_release_at: form.results_release_at,
      questions: result.items.map((i) => i.question), syllabus: (chapters.data ?? []).filter((c) => nodes.includes(c.id)).map((c) => ({ node_id: c.id, name: c.name })),
      blueprint: { slots: result.blueprint, total, seed: result.seed, difficulty: form.difficulty, bloom: form.bloom, stats: result.stats }, marking_scheme: result.scheme, variants: result.variants,
      meta: { generated: result.generated, fromBank: result.fromBank, shortfall: result.shortfall.marks, flagged: result.stats.flagged, provider: result.provider, items: result.items.map((i) => ({ id: i.question.id, from: i.from, flags: i.flags, cite: i.cite ?? null, difficulty: i.slot.difficulty, bloom: i.bloom, node_id: i.slot.node_id })) },
    });
    onDone(ids);
  });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const mix = <K extends string>(m: Record<K, number>, set: (v: Record<K, number>) => void, labels: Record<K, string>) => (
    <div className="row wrap gap-sm">{(Object.keys(m) as K[]).map((k) => <label key={k} className="col small bold">{labels[k]} %<input className="input co-num" type="number" min={0} max={100} value={m[k]} onChange={(e) => set({ ...m, [k]: Number(e.target.value) })} /></label>)}</div>);

  return (
    <Modal title="Exam wizard" onClose={onClose}>
      <ErrorNote error={error ?? chapters.error} />
      {!result ? (
        <div className="col gap-sm">
          <fieldset className="col gap-sm" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small bold">Classes (same grade)</legend>
            <div className="row wrap gap-sm">{allowed.map((s) => <label key={s.section_id} className="small row gap-sm"><input type="checkbox" checked={picked.includes(s.section_id)} onChange={() => { const n = toggle(picked, s.section_id); setPicked(n); if (!n.length) setNodes([]); }} />{s.label}</label>)}</div></fieldset>
          <div className="row wrap gap-sm">
            <label className="col small bold">Subject<select className="input dk-select" value={subject} onChange={(e) => { setSubject(e.target.value); setNodes([]); }}>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="col small bold">Exam<select className="input dk-select" value={term} onChange={(e) => setTerm(e.target.value)}>{TERMS.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="col small bold grow">Title<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`${subject} ${term}`} /></label>
          </div>
          <fieldset className="col gap-sm" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small bold">Chapters in the syllabus</legend>
            {!first ? <div className="small muted">Pick a class first.</div> : chapters.loading ? <div className="small muted">Loading chapters…</div> : !(chapters.data ?? []).length ? <div className="small muted">No chapters for {subject}.</div> : (
              <div className="col">{(chapters.data ?? []).map((c) => <label key={c.id} className="small row gap-sm"><input type="checkbox" checked={nodes.includes(c.id)} onChange={() => setNodes(toggle(nodes, c.id))} />{c.name}</label>)}</div>)}</fieldset>
          <div className="row wrap gap-sm">
            <label className="col small bold">Total marks<input className="input co-num" type="number" min={5} max={200} value={total} onChange={(e) => setTotal(Number(e.target.value))} /></label>
            <label className="col small bold">Duration (min)<input className="input co-num" type="number" min={10} max={300} value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></label>
            <label className="col small bold">Date and time<input className="input" type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} /></label>
          </div>
          <div><div className="small bold">Difficulty mix</div>{mix(diff, setDiff, LEVEL_LABEL)}</div>
          <div><div className="small bold">Thinking skill (Bloom) mix</div>{mix(bloom, setBloom, BLOOM_LABEL)}</div>
          <div className="row wrap gap-sm">
            <label className="col small bold">Visible to students and parents from<input className="input" type="datetime-local" value={relOverride} onChange={(e) => setRelOverride(e.target.value)} /><span className="tiny muted">Blank: 3 days before the exam</span></label>
            <label className="col small bold">Results released from<input className="input" type="datetime-local" value={resOverride} onChange={(e) => setResOverride(e.target.value)} /><span className="tiny muted">Blank: 2 days after the exam</span></label>
          </div>
          <button className="btn primary" disabled={busy || !ready} onClick={() => void draft()}>{busy ? 'Drafting the paper…' : 'Draft the paper'}</button>
        </div>
      ) : (
        <div className="col gap-sm">
          <div className="banner ok"><b>{result.stats.marks} marks</b> · {result.stats.n} questions · {result.fromBank} from the question bank · {result.generated} written by AI · {result.variants.length} variants (A/B/C)</div>
          {result.note && <div className="banner">{result.note}</div>}
          {result.shortfall.marks > 0 && <div className="banner err"><b>{result.shortfall.marks} marks short.</b> The bank and textbook did not have enough questions. Add questions to the bank, or save a shorter paper.</div>}
          {result.stats.flagged > 0 && <div className="banner">{result.stats.flagged} AI-written question{result.stats.flagged === 1 ? ' is' : 's are'} flagged because the textbook could not confirm them. The reviewer will see them.</div>}
          <div className="small"><b>Difficulty:</b> {LEVELS.map((l) => `${LEVEL_LABEL[l]} ${result.stats.byDifficulty?.[l] ?? 0}`).join(' · ')} · <b>Types:</b> {Object.entries(result.stats.byType ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>
          <div className="col gap-sm" style={{ maxHeight: 280, overflow: 'auto' }}>{result.items.map((i, n) => <div key={i.question.id} className={`co-q ${i.flags.length ? 'flag' : ''}`}><div className="small bold">{n + 1}. {i.question.text} <span className="pill">{i.question.marks}m</span> <span className="pill">{i.slot.difficulty}</span> <span className="pill">{i.from === 'bank' ? 'bank' : 'AI'}</span></div>{i.flags.length > 0 && <div className="tiny">{i.flags.join('; ')}</div>}</div>)}</div>
          <div className="row gap-sm wrap"><button className="btn" onClick={() => setResult(null)}>Back</button><button className="btn" disabled={busy} onClick={() => void draft()}>Draft again</button>
            <button className="btn primary" disabled={busy || !result.items.length} onClick={() => { if (result.shortfall.marks > 0 && !window.confirm('Save a paper that is short of marks?')) return; void save(); }}>Save for review</button></div>
        </div>)}
    </Modal>);
}
