// Shared plumbing for the classroom-api edge function: clients, errors, authorisation and usage helpers.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { pickProviders, type PickedProviders } from '../../../src/shared/providers/index.ts';

declare const Deno: { env: { get(k: string): string | undefined } };

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export type Db = any; // supabase client bound to schema `classroom`

export interface Grant { org_id: string; branch_id?: string | null; role: string; section_id?: string | null; student_id?: string | null }

export interface Ctx {
  body: Record<string, any>;
  /** Acts as the caller (RLS / role checks). */
  user: Db;
  /** Service role: answer keys + writes. Only used after the user client has authorised. */
  svc: Db;
  env: Record<string, string | undefined>;
  grants(): Promise<Grant[]>;
  /** Cloud providers for a school (settings.providers) — null entries mean "use the built-in logic". */
  providers(orgId: string, branchId?: string | null): Promise<PickedProviders>;
}

const ENV_KEYS = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'SARVAM_API_KEY', 'WHATSAPP_PROVIDER', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_API_VERSION', 'WHATSAPP_TEMPLATE_DIGEST'];

export function makeCtx(req: Request, body: Record<string, any>): Ctx {
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) throw new HttpError(500, 'The server is not set up yet.');
  const auth = req.headers.get('Authorization');
  if (!auth) throw new HttpError(401, 'Please sign in again.');
  const opts = { db: { schema: 'classroom' }, auth: { persistSession: false, autoRefreshToken: false } };
  const user = createClient(url, anon, { ...opts, global: { headers: { Authorization: auth } } });
  const svc = createClient(url, service, opts);
  const env: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) env[k] = Deno.env.get(k);

  let grantsP: Promise<Grant[]> | null = null;
  const grants = () => (grantsP ??= (async () => {
    const { data, error } = await user.rpc('whoami');
    if (error) throw new HttpError(401, 'Please sign in again.');
    return ((data as any)?.grants ?? []) as Grant[];
  })());

  const settingsCache = new Map<string, Promise<any>>();
  const providers = async (orgId: string, branchId?: string | null) => {
    const k = `${orgId}:${branchId ?? ''}`;
    if (!settingsCache.has(k)) settingsCache.set(k, settingsFor(svc, orgId, branchId));
    const s = await settingsCache.get(k);
    return pickProviders(env, s?.providers ?? null);
  };
  return { body, user, svc, env, grants, providers };
}

export async function settingsFor(svc: Db, orgId: string, branchId?: string | null): Promise<any | null> {
  let q = svc.from('school_settings').select('*').eq('org_id', orgId);
  if (branchId) q = q.eq('branch_id', branchId);
  const { data } = await q.limit(1);
  return data?.[0] ?? null;
}

// ───────────────────────── helpers ─────────────────────────
export function str(v: unknown, name: string, max = 20000): string {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `${name} is required.`);
  if (v.length > max) throw new HttpError(400, `${name} is too long.`);
  return v;
}
export const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Calls a user-scoped RPC; any failure means the caller is not allowed (or the row does not exist). */
export async function authorise<T = any>(ctx: Ctx, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await ctx.user.rpc(fn, args);
  if (error) throw new HttpError(403, "You don't have access to this.");
  return data as T;
}

export async function svcRpc<T = any>(ctx: Ctx, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await ctx.svc.rpc(fn, args);
  if (error) throw new HttpError(500, `Could not save (${fn}).`);
  return data as T;
}

export async function one(ctx: Ctx, table: string, col: string, val: string, select = '*'): Promise<any> {
  const { data, error } = await ctx.svc.from(table).select(select).eq(col, val).limit(1);
  if (error) throw new HttpError(500, 'Could not read the data.');
  if (!data?.length) throw new HttpError(404, 'Not found.');
  return data[0];
}

export async function paidAllowed(ctx: Ctx, org: string, branch?: string | null): Promise<boolean> {
  try {
    const { data, error } = await ctx.svc.rpc('usage_allowed', { p_org: org, p_branch: branch ?? null });
    return !error && data === true;
  } catch { return false; }
}

export async function logUsage(ctx: Ctx, p: Record<string, unknown>): Promise<void> {
  try { await ctx.svc.rpc('record_usage', { p }); } catch { /* usage logging must never break the answer */ }
}

export async function cacheGet<T = any>(ctx: Ctx, key: string): Promise<T | null> {
  try { const { data } = await ctx.svc.rpc('cache_get', { p_key: key }); return (data ?? null) as T | null; } catch { return null; }
}
export async function cachePut(ctx: Ctx, key: string, kind: string, value: unknown): Promise<void> {
  try { await ctx.svc.rpc('cache_put', { p_key: key, p_kind: kind, p_value: value }); } catch { /* best effort */ }
}

export async function sha(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Org / branch of a student: from the caller's own grants when possible, else the students table. */
export async function orgOfStudent(ctx: Ctx, studentId: string): Promise<{ org_id: string; branch_id: string | null; section_id: string | null }> {
  const g = (await ctx.grants()).find((x) => x.student_id === studentId);
  if (g) return { org_id: g.org_id, branch_id: g.branch_id ?? null, section_id: g.section_id ?? null };
  const { data } = await ctx.svc.from('students').select('org_id,branch_id,section_id').eq('id', studentId).limit(1);
  if (data?.[0]?.org_id) return { org_id: data[0].org_id, branch_id: data[0].branch_id ?? null, section_id: data[0].section_id ?? null };
  const any = (await ctx.grants())[0];
  if (!any) throw new HttpError(403, "You don't have access to this.");
  return { org_id: any.org_id, branch_id: any.branch_id ?? null, section_id: null };
}

/** The questions of a worksheet / exam row: `{items}` or a bare array. */
export function itemsOf(questions: any): any[] {
  if (Array.isArray(questions)) return questions;
  if (Array.isArray(questions?.items)) return questions.items;
  return [];
}

/** A question without anything that gives the answer away. */
export function stripKey(q: any): any {
  if (!isObj(q)) return q;
  const { answer: _a, explain: _e, rubric: _r, similar: _s, ...rest } = q;
  return rest;
}
