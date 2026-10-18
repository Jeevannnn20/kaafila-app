import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { NotReady } from './plan.ts';
import { IllegalTransition } from './state.ts';
import type { CommandStore } from './types.ts';
export function createServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Configure the Supabase URL and server key in .env.local');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
export function createCommandStore(): CommandStore {
  const client = createServerClient();
  return { async call<T>(action: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc('kaafila_command', { p_action: action, p_args: args });
    if (error) {
      if (error.message === 'NotReady') throw new NotReady();
      if (error.message === 'IllegalTransition') throw new IllegalTransition();
      if (error.message === 'AlreadyClaimed') throw new Error('AlreadyClaimed');
      if (error.message === 'StaleConfirmation') throw new Error('StaleConfirmation');
      if (error.message === 'NotFound') throw new Error('NotFound');
      // Do not expose raw database errors: constraint details may contain budgets or tokens.
      throw new Error('Database operation failed');
    }
    return data as T;
  } };
}
