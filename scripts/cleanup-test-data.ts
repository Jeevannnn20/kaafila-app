// Deletes only explicitly tagged fixtures. Foreign-key cascades remove their private data and events.
import { createClient } from '@supabase/supabase-js';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing Supabase server configuration.'); process.exit(1); }
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await client.from('trips').delete().like('name', '[test]%').select('id');
if (error) { console.error('Test cleanup failed. Check the Supabase connection and permissions.'); process.exit(1); }
console.log(`Removed ${data.length} [test] trip(s) and their dependent data.`);
