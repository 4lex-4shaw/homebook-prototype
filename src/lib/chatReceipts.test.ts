import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { mergePhase4 } from './providerRemote';
import { formatVoiceClock } from '../components/VoiceNotes';

describe('chat receipts, reactions, and voice clocks', () => {
  it('marks a sent message seen when the other side has a read receipt', () => {
    const state = {
      ...emptyHomeState(),
      messages: [{
        id: 'msg-1',
        threadId: 'thread-pat',
        from: 'customer' as const,
        body: 'On my way',
        createdAt: '2026-12-24T12:00:00.000Z',
      }],
    };
    const next = mergePhase4(state, {
      reads: [{ message_id: 'msg-1', reader_role: 'provider', seen_at: '2026-12-24T12:01:00.000Z' }],
    });
    expect(next.messages[0]?.seenAt).toBe('2026-12-24T12:01:00.000Z');
    expect(next.messages[0]?.seenBy).toBe('provider');
  });

  it('ships a mark_thread_read migration after the latest repo version', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261224150000_mark_thread_read.sql', import.meta.url), 'utf8');
    expect(sql).toContain('function public.mark_thread_read');
    expect(sql).toContain('household.message_reads');
    expect(sql).toContain('Apply after 20261223185000_provider_visit_ownership.sql');
    const page = readFileSync(new URL('../pages/messages.tsx', import.meta.url), 'utf8');
    expect(page).toContain('markThreadReadRemote(threadId)');
  });

  it('formats a voice clock instead of leaving the player at 0:00', () => {
    expect(formatVoiceClock(0)).toBe('0:00');
    expect(formatVoiceClock(0.9)).toBe('0:01');
    expect(formatVoiceClock(9)).toBe('0:09');
    expect(formatVoiceClock(75)).toBe('1:15');
    const player = readFileSync(new URL('../components/VoiceNotes.tsx', import.meta.url), 'utf8');
    expect(player).toContain('preload="metadata"');
    expect(player).toContain('resolveAudioDuration');
    expect(player).toContain('voice-player-time');
    expect(player).toContain('Play voice note');
  });
});
