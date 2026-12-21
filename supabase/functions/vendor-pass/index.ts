// Opens a public vendor pass. Expired or revoked tokens return no home rows.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ status: 'expired' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!url || !anon) return json({ status: 'expired' }, 500);
  let token = '';
  try {
    const body = await req.json() as { token?: string };
    token = typeof body.token === 'string' ? body.token : '';
  } catch {
    return json({ status: 'expired' }, 400);
  }
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const opened = await client.rpc('open_vendor_pass', { p_token: token });
  if (opened.error || !opened.data || typeof opened.data !== 'object') {
    return json({ status: 'expired' });
  }
  const row = opened.data as { status?: string };
  if (row.status !== 'active') return json({ status: 'expired' });
  return json(opened.data as Record<string, unknown>);
});
