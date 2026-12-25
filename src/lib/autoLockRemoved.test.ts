import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('..', import.meta.url);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    if (/\.test\.(ts|tsx)$/.test(name)) return [];
    return /\.(ts|tsx|css)$/.test(name) ? [path] : [];
  });
}

describe('auto-lock flows removed', () => {
  const files = walk(SRC.pathname);
  const sources = files.map((path) => ({ path, text: readFileSync(path, 'utf8') }));

  it('does not keep auto-lock UI, timers, or visit-window lock state in app source', () => {
    const banned = [
      'Visit-Window Auto-Lock',
      'visitWindowLock',
      'currentVisitLock',
      'vault-helper-locked',
      'writeVaultSettings',
      'readVaultSettings',
      'vaultVisibleAt',
      'vaultLockCopy',
      'Unlock door code 30m before visit',
      'Codes open 30 minutes before a visit',
      'Door codes unlock only 30m before scheduled visits',
      'Wi-Fi opens with the visit window',
    ];
    const hits = sources.flatMap(({ path, text }) => (
      banned.filter((phrase) => text.includes(phrase)).map((phrase) => `${path}: ${phrase}`)
    ));
    expect(hits).toEqual([]);
  });

  it('does not start a vault auto-relock timer', () => {
    const vaultPanel = readFileSync(new URL('../components/VaultPanel.tsx', import.meta.url), 'utf8');
    const houseHome = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
    expect(vaultPanel).not.toContain('90_000');
    expect(vaultPanel).not.toMatch(/setTimeout\([\s\S]*setUnlocked\(false\)/);
    expect(houseHome).not.toContain('90_000');
    expect(houseHome).not.toContain('Visit-Window Auto-Lock');
  });

  it('clears leftover auto-lock settings on startup', () => {
    const main = readFileSync(new URL('../main.tsx', import.meta.url), 'utf8');
    const vault = readFileSync(new URL('./vault.ts', import.meta.url), 'utf8');
    expect(main).toContain('clearLegacyVaultLockSettings');
    expect(vault).toContain("homebook.vault.settings.v1");
    expect(vault).toContain('removeItem(VAULT_SETTINGS_KEY)');
  });

  it('ships a migration that turns visit-window auto-lock off without applying it here', () => {
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261225020000_remove_visit_window_auto_lock.sql', import.meta.url),
      'utf8',
    );
    expect(sql).toContain('visit_window_lock = false');
    expect(sql).toContain('Do not run this from the coding agent against production');
    expect(sql).not.toContain('helper_in_visit_window');
    const pull = sql.slice(sql.indexOf('function public.provider_pull'));
    expect(pull).not.toContain("jsonb_set(r.payload, '{body}'");
  });
});
