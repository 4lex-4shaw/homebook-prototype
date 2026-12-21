// Translates house notes, room guides, hotspot labels, and inbox messages.
// Caches rows in household.translation_cache when the caller is a home member.
// Demo and missing-model setups return a local fallback instead of failing closed.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DEMO_ES: Record<string, string> = {
  'Wi-Fi': 'Wi-Fi',
  Kitchen: 'Cocina',
  Entry: 'Entrada',
  Pets: 'Mascotas',
  Plants: 'Plantas',
  Laundry: 'Lavandería',
  'Please always wipe the espresso machine with a dry cloth only. The steam wand spots if it\'s wet.':
    'Limpia siempre la máquina de espresso solo con un paño seco. La varilla de vapor se mancha si está mojada.',
  'Thank you for today. The fiddle leaf looks happier than I left it.':
    'Gracias por hoy. El ficus se ve más contento que cuando lo dejé.',
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

function demoTranslate(text: string, to: string): string | null {
  if (to === 'es') return DEMO_ES[text] ?? null;
  return null;
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only.' }, 405);

  let body: { text?: string; from?: string; to?: string; homeId?: string };
  try {
    body = await req.json() as { text?: string; from?: string; to?: string; homeId?: string };
  } catch {
    return json({ ok: false, error: 'The translation request was empty.' }, 400);
  }
  const text = (body.text ?? '').trim();
  const from = (body.from ?? 'en').slice(0, 8);
  const to = (body.to ?? 'en').slice(0, 8);
  if (!text) return json({ ok: false, error: 'Add text to translate.' }, 400);
  if (from === to) return json({ ok: true, translated: text, cached: false, fallback: false });

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  const hash = await sha256(`${from}|${to}|${text}`);

  if (url && anon && authHeader.toLowerCase().startsWith('bearer ') && body.homeId) {
    const client = createClient(url, anon, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const cached = await client.rpc('translation_lookup', {
      p_home_id: body.homeId,
      p_source_hash: hash,
      p_target_lang: to,
    });
    if (!cached.error && typeof cached.data === 'string' && cached.data) {
      return json({ ok: true, translated: cached.data, cached: true, fallback: false });
    }
  }

  const modelKey = Deno.env.get('TRANSLATE_API_KEY') ?? '';
  let translated = demoTranslate(text, to);
  let fallback = !translated;
  if (!translated && modelKey) {
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${modelKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: `Translate household notes from ${from} to ${to}. Keep codes, names, and Wi-Fi passwords unchanged.` },
            { role: 'user', content: text },
          ],
        }),
      });
      const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
      translated = payload.choices?.[0]?.message?.content?.trim() || null;
      fallback = !translated;
    } catch {
      translated = null;
    }
  }
  const out = translated ?? text;

  if (url && anon && authHeader.toLowerCase().startsWith('bearer ') && body.homeId && translated) {
    const client = createClient(url, anon, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await client.rpc('translation_store', {
      p_home_id: body.homeId,
      p_source_hash: hash,
      p_source_lang: from,
      p_target_lang: to,
      p_source_text: text.slice(0, 4000),
      p_translated_text: out.slice(0, 4000),
    });
  }

  return json({ ok: true, translated: out, cached: false, fallback: fallback || out === text });
});
