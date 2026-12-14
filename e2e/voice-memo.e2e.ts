import { expect, test } from '@playwright/test';

test('Stop ends an iPhone recording even when speech recognition throws and onstop never fires', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      continuous = false;
      interimResults = false;
      lang = 'en-US';
      onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {}
      stop() {
        throw new DOMException('recognition is not running', 'InvalidStateError');
      }
      abort() {
        throw new DOMException('recognition is not running', 'InvalidStateError');
      }
    }
    const host = window as unknown as {
      SpeechRecognition: typeof FakeRecognition;
      webkitSpeechRecognition: typeof FakeRecognition;
    };
    host.SpeechRecognition = FakeRecognition;
    host.webkitSpeechRecognition = FakeRecognition;

    class FakeRecorder {
      state = 'inactive';
      mimeType: string;
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      constructor(_stream: unknown, options?: { mimeType?: string }) {
        this.mimeType = options?.mimeType || 'audio/mp4';
      }
      start() {
        this.state = 'recording';
      }
      requestData() {
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }) });
      }
      stop() {
        this.state = 'inactive';
      }
    }
    const media = window as unknown as { MediaRecorder: typeof FakeRecorder & { isTypeSupported: (type: string) => boolean } };
    media.MediaRecorder = FakeRecorder as unknown as typeof media.MediaRecorder;
    media.MediaRecorder.isTypeSupported = (type: string) => type === 'audio/mp4';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      get: () => ({
        getUserMedia: async () =>
          ({
            getTracks: () => [{ stop() {}, kind: 'audio', readyState: 'live' }],
            getAudioTracks: () => [{ stop() {} }],
          }) as unknown as MediaStream,
      }),
    });
  });

  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.goto('/homebook-prototype/#/voice/sp-maria');
  await page.getByRole('button', { name: 'Record memo' }).click();
  await expect(page.getByRole('button', { name: /Stop/ })).toBeVisible();
  await page.getByRole('button', { name: /Stop/ }).click();
  await expect(page.getByText('Recording saved. Play it back, edit the words, then send it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record memo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play the memo' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Transcript' }).fill('She missed under the bed.');
  await page.getByRole('button', { name: 'Submit voice feedback' }).click();
  await expect(page.getByText('Voice note saved for Maria')).toBeVisible();
  await expect(page.getByText('She missed under the bed.')).toBeVisible();
});

test('a typed note still saves when there is no recording', async ({ page }) => {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.goto('/homebook-prototype/#/voice/sp-maria');
  await page.getByRole('textbox', { name: 'Transcript' }).fill('Typed because the mic failed.');
  await page.getByRole('button', { name: 'Submit voice feedback' }).click();
  await expect(page.getByText('Note saved for Maria. No audio was stored.')).toBeVisible();
  await expect(page.getByText('Typed because the mic failed.')).toBeVisible();
  await expect(page.getByText('No audio was stored. The written note is saved.')).toBeVisible();
});
