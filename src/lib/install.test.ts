import { describe, expect, it } from 'vitest';
import { homebookShareData, installMode } from './install';

describe('install mode', () => {
  it('hides the install step once the app is on the home screen', () => {
    expect(installMode({ standalone: true, ios: true, canPrompt: false })).toBe('installed');
  });

  it('uses the browser install prompt when the phone offers one', () => {
    expect(installMode({ standalone: false, ios: false, canPrompt: true })).toBe('prompt');
  });

  it('uses the iPhone share steps when Safari will not install on its own', () => {
    expect(installMode({ standalone: false, ios: true, canPrompt: false })).toBe('ios');
    expect(installMode({ standalone: false, ios: false, canPrompt: false })).toBe('manual');
  });

  it('builds a share payload for the live app address', () => {
    expect(homebookShareData('https://4lex-4shaw.github.io/homebook-prototype/')).toEqual({
      title: 'Homebook',
      text: 'Open Homebook from your home screen.',
      url: 'https://4lex-4shaw.github.io/homebook-prototype/',
    });
  });
});
