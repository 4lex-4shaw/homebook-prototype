// Transcription + translation stub. Phase 4 wires a speech model here.
// The browser never downloads Whisper weights.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: cors });
  }
  return new Response(JSON.stringify({ text: '', translated: '', pending: true }), {
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
});
