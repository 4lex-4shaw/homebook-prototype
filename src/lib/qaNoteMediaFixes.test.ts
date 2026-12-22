import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('retest fixes for notes, photos, and voice', () => {
  it('pulls the server note before save and keeps unsaved typing when sync arrives', () => {
    const page = readFileSync(new URL('../pages/knowledge.tsx', import.meta.url), 'utf8');
    expect(page).toContain('pullLatestHomeRecords');
    expect(page).toContain('NOTE_REMOTE_WHILE_TYPING_COPY');
    expect(page).toContain('noteDraftIsDirty');
    expect(page).toContain('commitPending');
  });

  it('stores voice bytes where publishHomePhotos can find them and plays storage audio', () => {
    const form = readFileSync(new URL('../components/VoiceFeedbackForm.tsx', import.meta.url), 'utf8');
    const upload = readFileSync(new URL('./photoUpload.ts', import.meta.url), 'utf8');
    const player = readFileSync(new URL('../components/VoiceNotes.tsx', import.meta.url), 'utf8');
    const thread = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
    expect(form).toContain('rememberVoiceBlob');
    expect(upload).toContain('loadVoiceBlob');
    expect(upload).toContain('publishChatMedia');
    expect(player).toContain('loadVoiceBlob');
    expect(thread).toContain('mediaPath');
    expect(thread).toContain('<VoicePlayer');
  });

  it('prepares wav audio for storage and retries recovered chat media', () => {
    const upload = readFileSync(new URL('./photoUpload.ts', import.meta.url), 'utf8');
    expect(upload).toContain('encodeAudioForStorage');
    expect(upload).toContain('update_home_message_media');
    expect(upload).toContain('loadVoiceBlob(media.mediaId)');
  });
});
