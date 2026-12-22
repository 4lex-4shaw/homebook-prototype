import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { audioTypeAllowed, normalizeAudioType, normalizeVideoType } from './homeAudio';

describe('home audio storage types', () => {
  it('normalizes wav aliases and keeps webm and mp3', () => {
    expect(normalizeAudioType('audio/wav')).toBe('audio/wav');
    expect(normalizeAudioType('audio/x-wav')).toBe('audio/wav');
    expect(normalizeAudioType('audio/wave')).toBe('audio/wav');
    expect(normalizeAudioType('audio/mp3')).toBe('audio/mpeg');
    expect(normalizeAudioType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(audioTypeAllowed('audio/wav')).toBe(true);
    expect(normalizeVideoType('')).toBe('video/mp4');
  });

  it('lets the media bucket store wav and can attach a recovered chat path', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222210000_wav_audio_and_message_media_update.sql', import.meta.url), 'utf8');
    expect(sql).toContain("'audio/wav'");
    expect(sql).toContain('function public.update_home_message_media');
    expect(sql).toContain('Apply after 20261222200000_message_authors_and_visit_privacy.sql');
  });
});
