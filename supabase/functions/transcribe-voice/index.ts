// Transcription + translation stub. Phase 4 wires a speech model here.
// The browser never downloads Whisper weights.

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*' } });
  }
  return new Response(JSON.stringify({ text: '', translated: '', pending: true }), {
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
});
