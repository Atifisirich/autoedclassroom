// Loads the CBSE syllabus graph and the demo lessons into the `classroom` schema through the app's own API.
// Usage: SEED_PASSWORD=... node supabase/seed/seed.mjs   (built from this file by `npm run seed`)
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { DEMO_LESSONS } from '../../src/shared/demoLessons.ts';
import { validateScript } from '../../src/shared/lesson/validate.ts';

const url = process.env.SUPABASE_URL ?? 'https://cixiopoeudhyxbmsgyyl.supabase.co';
const key = process.env.SUPABASE_ANON_KEY ?? readFileSync('.env', 'utf8').match(/VITE_SUPABASE_ANON_KEY=(.*)/)![1].trim();
const pw = process.env.SEED_PASSWORD;
if (!pw) throw new Error('Set SEED_PASSWORD');
const ORG = '6a7d4706-5e49-4594-84fc-2218c30a5020';

async function login(email: string) {
  const c = createClient(url, key, { db: { schema: 'classroom' }, auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: pw! });
  if (error) throw new Error(`${email}: ${error.message}`);
  return c;
}
const must = <T>(r: { data: T; error: any }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const TOPIC: Record<string, [number, string, string]> = {
  'g6-math-fractions': [6, 'Mathematics', 'Fractions as equal parts of a whole'],
  'g6-sci-photosynthesis': [6, 'Science', 'Photosynthesis'],
  'g7-math-equations': [7, 'Mathematics', 'Solving simple equations'],
  'g7-sci-circuits': [7, 'Science', 'Electric current and circuits'],
  'g8-math-linear-graphs': [8, 'Mathematics', 'Linear graphs'],
  'g8-sci-force-pressure': [8, 'Science', 'Force and pressure'],
};

const admin = await login('admin.cls@demo.autoed.school');
const syllabus = JSON.parse(readFileSync('supabase/seed/syllabus.json', 'utf8'));
console.log('syllabus', must(await admin.rpc('load_syllabus', { p: syllabus }), 'load_syllabus'));

const rev = await login('reviewer@demo.autoed.school');
for (const l of DEMO_LESSONS) {
  const t = TOPIC[l.id];
  let nodeId: string | null = null;
  if (t) {
    const { data } = await rev.from('syllabus_nodes').select('id').eq('grade', t[0]).eq('subject', t[1]).eq('kind', 'topic').eq('name', t[2]).limit(1);
    nodeId = data?.[0]?.id ?? null;
  }
  const script = { ...l.script, skills: l.script.skills.map((s) => ({ ...s, nodeId: nodeId ?? s.nodeId })) };
  const checks = validateScript(script);
  const title = l.script.title;
  const existing = (await rev.from('lesson_scripts').select('id,status').eq('org_id', ORG).eq('title', title)).data ?? [];
  if (existing.length) { console.log('exists', l.id, existing[0].status); continue; }
  const row = must(await rev.from('lesson_scripts').insert({ org_id: ORG, node_id: nodeId, grade: l.script.grade, subject: l.script.subject, title, script, checks, generated_by: 'demo-seed' }).select('id').single(), 'insert ' + l.id);
  if (!checks.ok) { console.log('NOT submitted (checks failed)', l.id, checks.errors.slice(0, 3)); continue; }
  must(await rev.rpc('script_review', { p_script: row.id, p_action: 'submit', p_note: null }), 'submit');
  must(await rev.rpc('script_review', { p_script: row.id, p_action: 'approve', p_note: 'Demo lesson checked' }), 'approve');
  console.log('checked', l.id, `${checks.stats.minutes} min`);
}
