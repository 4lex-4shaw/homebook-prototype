import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function channel(hex: string, index: number): number {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function contrast(foreground: string, background: string): number {
  const lum = (hex: string) => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
  const lighter = Math.max(lum(foreground), lum(background));
  const darker = Math.min(lum(foreground), lum(background));
  return (lighter + 0.05) / (darker + 0.05);
}

describe('visual tokens', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const token = (name: string) => {
    const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    if (!match) throw new Error(`missing ${name}`);
    return match[1];
  };

  it('keeps faint text at least 4.5:1 on the page background', () => {
    expect(contrast(token('--faint'), token('--bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('--muted'), token('--bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('always uses the restored light paper palette', () => {
    expect(css).toContain('color-scheme: light');
    expect(css).not.toContain('prefers-color-scheme: dark');
    expect(css).toContain('--bg: #F7F6F1');
    expect(css).toContain('--accent: #165B33');
    expect(css).not.toContain('--bg: #141210');
    expect(css).not.toContain('--accent: #7eb8c6');
  });

  it('uses 44px targets for chips and small buttons', () => {
    expect(css).toMatch(/\.btn-small \{ min-height: 44px/);
    expect(css).toMatch(/\.chip, \.chip-button \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.brand \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.side-link, \.bn-link \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.tap-inline \{[^}]*min-width: 44px/);
    expect(css).toMatch(/\.cal-day \{[^}]*min-width: 44px/);
    expect(css).toMatch(/\.leaflet-control-attribution a \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.leaflet-control-attribution a \{[^}]*min-width: 44px/);
    expect(css).toMatch(/\.bubble \{[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/\.split > \* \{[^}]*overflow-wrap: anywhere/);
  });
});
