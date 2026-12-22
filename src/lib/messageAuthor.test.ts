import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { messageAuthorLabel, publicAuthorName } from './messageAuthor';

describe('chat author display names', () => {
  it('shows a person name for the viewer and hides email prefixes', () => {
    expect(messageAuthorLabel({
      message: { from: 'customer', authorName: 'Homeowner' },
      viewerUserId: 'user-a',
      persona: 'customer',
      demo: false,
      providerFirst: 'Pat',
    })).toBe('Homeowner');
    expect(publicAuthorName('fv5z2nvm+pm2conf', 'Homeowner')).toBe('Homeowner');
    expect(publicAuthorName('casey@example.com', 'Co-owner')).toBe('Co-owner');
    expect(publicAuthorName('Casey Coowner (HB test)', 'Co-owner')).toBe('Casey Coowner (HB test)');
  });

  it('keeps list_home_messages volatile and never returns an email prefix', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222211000_chat_author_display_names.sql', import.meta.url), 'utf8');
    expect(sql).toContain('volatile');
    expect(sql).toContain('Homeowner');
    expect(sql).not.toContain('split_part');
    expect(sql).not.toContain('u.email');
    expect(sql).toContain('Apply after 20261222200000_message_authors_and_visit_privacy.sql');
  });
});
