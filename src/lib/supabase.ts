import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

/** Same Supabase project and login as AutoEd CRM / ERP / OS. All Classroom data lives in the `classroom` schema. */
export const supabase = createClient(url, key, {
  db: { schema: 'classroom' },
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'autoed-classroom-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
});

export class ApiError extends Error {}

export async function rpc<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new ApiError(error.message);
  return data as T;
}

/** Calls the `classroom-api` edge function (AI work that needs answer keys or vendor keys). */
export async function fn<T = any>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('classroom-api', { body: { action, ...payload } });
  if (error) {
    let msg = error.message;
    try { const body = await (error as any).context?.json?.(); if (body?.error) msg = body.error; } catch { /* keep message */ }
    throw new ApiError(msg);
  }
  if (data?.error) throw new ApiError(data.error);
  return data as T;
}
