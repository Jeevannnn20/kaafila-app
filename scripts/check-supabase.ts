// Server-side CLI only. Run through `npm run check:supabase` using Node 22.18+.
import { createClient } from '@supabase/supabase-js';

function redact(message: string): string {
  for (const [name, value] of Object.entries(process.env)) {
    if (value && /KEY|SECRET|TOKEN|PASSWORD/i.test(name)) {
      message = message.split(value).join('[redacted]');
      message = message.split(encodeURIComponent(value)).join('[redacted]');
    }
  }
  return message.replace(/sb_secret_[A-Za-z0-9_-]+/g, '[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]');
}

async function check(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error('Set the Supabase URL and server key in .env.local.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Use the HTTPS Supabase Project URL without embedded credentials.');
  }
  if (!key.startsWith('sb_secret_')) {
    let role: unknown;
    try {
      role = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString('utf8')).role;
    } catch {
      throw new Error('Use a Supabase Secret key or a legacy service_role key.');
    }
    if (role !== 'service_role') throw new Error('Use the server Secret key or service_role key, not a publishable/anon key.');
  }
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // This table is deliberately absent. PGRST205/42P01 proves that the API
  // accepted the credentials and reached the database/schema; nothing is written.
  const { error, status } = await client.from('__kaafila_connection_probe__')
    .select('id').limit(1).abortSignal(AbortSignal.timeout(15000));
  if (error && !(status === 404 && ['PGRST205', '42P01'].includes(error.code))) {
    throw new Error(error.message || 'Supabase connection failed.');
  }
  console.log('Supabase connection OK');
}

check().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : 'Supabase connection failed.'));
  process.exitCode = 1;
});
