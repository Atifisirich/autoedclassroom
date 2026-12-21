// Lets the type-checker follow the edge function's `jsr:` import when a test loads supabase/functions/classroom-api/actions/teach.ts (the tests mock lib.ts at run time).
declare module 'jsr:@supabase/supabase-js@2' { export function createClient(...args: any[]): any }
