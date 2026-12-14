import { describe, expect, it } from 'vitest';
import { clipFromRecord } from './audioStore';

describe('clipFromRecord', () => {
  it('rebuilds a clip from bytes so iOS does not have to store a Blob', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const clip = clipFromRecord({ bytes, mimeType: 'audio/mp4' });
    expect(clip?.mimeType).toBe('audio/mp4');
    expect(clip?.blob.size).toBe(4);
    expect(clip?.blob.type).toBe('audio/mp4');
  });

  it('still reads a clip that was stored as a Blob', () => {
    const blob = new Blob([new Uint8Array([5, 6])], { type: 'audio/webm' });
    const clip = clipFromRecord({ blob, mimeType: 'audio/webm' });
    expect(clip?.blob).toBe(blob);
  });

  it('ignores an empty record', () => {
    expect(clipFromRecord(null)).toBeNull();
    expect(clipFromRecord({ bytes: new ArrayBuffer(0), mimeType: 'audio/mp4' })).toBeNull();
  });
});
