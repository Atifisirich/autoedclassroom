// Compact editor for one exam question (all five types).
import type { Question, QuestionType } from '../../shared/types';
import { blankQuestion } from './lib';

export const Q_TYPE_LABEL: Record<QuestionType, string> = { mcq: 'Multiple choice', numeric: 'Number answer', short: 'Short answer', steps: 'Step-by-step working', long: 'Long answer' };
const TYPES = Object.keys(Q_TYPE_LABEL) as QuestionType[];

export default function QuestionFields({ q, n, onChange, onDelete }: { q: Question; n: number; onChange: (q: Question) => void; onDelete: () => void }) {
  const set = (p: Partial<Question>) => onChange({ ...q, ...p });
  const opts = q.options ?? []; const rubric = q.rubric ?? [];
  const setType = (type: QuestionType) => { const b = blankQuestion(type, []); onChange({ ...b, id: q.id, text: q.text, marks: q.marks || b.marks, skill: q.skill, answer: type === 'long' ? undefined : q.answer ?? '', options: type === 'mcq' ? (opts.length ? opts : b.options) : undefined, rubric: type === 'steps' || type === 'long' ? (rubric.length ? rubric : b.rubric) : undefined }); };
  return (
    <div className="card flat col gap-sm">
      <div className="row gap-sm wrap"><span className="bold">Q{n}</span>
        <select className="input dk-select" value={q.type} onChange={(e) => setType(e.target.value as QuestionType)} aria-label={`Question ${n} type`}>{TYPES.map((t) => <option key={t} value={t}>{Q_TYPE_LABEL[t]}</option>)}</select>
        <label className="row gap-sm small bold">Marks<input className="input" style={{ width: 74 }} type="number" min={0} step={0.5} value={q.marks} onChange={(e) => set({ marks: Number(e.target.value) || 0 })} /></label>
        {(q.type === 'long' || q.type === 'steps') && <span className="pill amber">AI marks + teacher check</span>}
        <span className="grow" /><button className="btn ghost sm" onClick={onDelete}>Remove</button></div>
      <textarea className="input" rows={2} placeholder="Question" value={q.text} onChange={(e) => set({ text: e.target.value })} aria-label={`Question ${n} text`} />
      {q.type === 'mcq' && (<div className="col gap-sm">
        {opts.map((o, i) => (<div key={i} className="row gap-sm">
          <input type="radio" name={`exam-ans-${q.id}`} checked={!!o && q.answer === o} onChange={() => set({ answer: o })} aria-label={`Option ${i + 1} is correct`} />
          <input className="input" placeholder={`Option ${i + 1}`} value={o} onChange={(e) => set({ options: opts.map((x, j) => (j === i ? e.target.value : x)), answer: q.answer === o && o ? e.target.value : q.answer })} />
          <button className="btn ghost sm" onClick={() => set({ options: opts.filter((_, j) => j !== i), answer: q.answer === o ? '' : q.answer })} aria-label="Remove option">✕</button></div>))}
        <div className="row gap-sm"><button className="btn sm" onClick={() => set({ options: [...opts, ''] })}>+ Option</button><span className="small muted">Select the circle next to the correct option.</span></div></div>)}
      {q.type !== 'mcq' && q.type !== 'long' && <input className="input" placeholder={q.type === 'steps' ? 'Final answer' : q.type === 'short' ? 'Accepted answer (use | between alternatives)' : 'Answer (number)'} value={q.answer ?? ''} onChange={(e) => set({ answer: e.target.value })} aria-label={`Question ${n} answer`} />}
      {(q.type === 'steps' || q.type === 'long') && (<div className="col gap-sm"><span className="small bold">Marking rubric</span>
        {rubric.map((r, i) => (<div key={i} className="row gap-sm">
          <input className="input" placeholder="What earns the mark" value={r.step} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, step: e.target.value } : x)) })} />
          {q.type === 'steps' && <input className="input" placeholder="Expected line" value={r.expect ?? ''} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, expect: e.target.value } : x)) })} />}
          <input className="input" style={{ width: 74 }} type="number" min={0} step={0.5} value={r.marks} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, marks: Number(e.target.value) || 0 } : x)) })} aria-label="Marks" />
          <button className="btn ghost sm" onClick={() => set({ rubric: rubric.filter((_, j) => j !== i) })} aria-label="Remove rubric step">✕</button></div>))}
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ rubric: [...rubric, { step: '', marks: 1 }] })}>+ Rubric step</button></div>)}
    </div>);
}
