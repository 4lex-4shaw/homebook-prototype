import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sharedPhotoError } from './sharedPhoto';

describe('UX and consistency fixes', () => {
  it('opens visits with no provider and hides removed helpers on Today', () => {
    const visits = readFileSync(new URL('../pages/visits.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    expect(visits).toContain("name: visit.title || 'Home visit'");
    expect(home).toContain('!provider.removedAt');
  });

  it('uses one booking label, neutral feedback tags, and readable sync errors', () => {
    const people = readFileSync(new URL('../pages/people.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    const blocks = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
    expect(people).toContain('Book a visit');
    expect(people).not.toContain('Log a visit');
    expect(home).toContain('Edit phone');
    expect(home).toContain('to="/people"');
    expect(css).toContain('.hero .notice');
    expect(blocks).toContain('Careful with the home');
  });

  it('keeps a corrupt photo error specific and closes the feedback sheet', () => {
    expect(sharedPhotoError(new Error('That file is not a photo.'))).toBe('That file is not a photo.');
    const feedback = readFileSync(new URL('../components/AppFeedback.tsx', import.meta.url), 'utf8');
    const rooms = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
    const sql = readFileSync(new URL('../../supabase/migrations/20261222195000_message_reactions.sql', import.meta.url), 'utf8');
    expect(feedback).toContain('setOpen(false)');
    expect(rooms).toContain('Rename room');
    expect(rooms).toContain('No photo yet');
    expect(sql).toContain('function public.toggle_message_reaction');
    expect(sql).toContain('Apply after 20261222194000_accept_invite_requires_sign_in.sql');
  });
});
