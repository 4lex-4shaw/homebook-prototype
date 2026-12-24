import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShareActions } from './ShareActions';
import { whatsappHref } from '../lib/shareInvite';

describe('ShareActions', () => {
  it('makes WhatsApp the primary phone action and keeps Messages and Copy link secondary', () => {
    const text = 'Riley, Chelsea apartment invited you to Homebook.';
    const url = 'https://example.test/#/invite/tok';
    const html = renderToStaticMarkup(createElement(ShareActions, {
      contact: '9175550199',
      subject: 'Homebook invite',
      text,
      url,
    }));
    const whatsappAt = html.indexOf('data-testid="share-whatsapp"');
    const messagesAt = html.indexOf('data-testid="share-sms"');
    const copyAt = html.indexOf('data-testid="share-copy"');
    expect(whatsappAt).toBeGreaterThan(-1);
    expect(messagesAt).toBeGreaterThan(whatsappAt);
    expect(copyAt).toBeGreaterThan(messagesAt);
    expect(html).toContain('class="btn"');
    expect(html).toContain('>WhatsApp<');
    expect(html).toContain('>Messages<');
    expect(html).toContain('>Copy link<');
    expect(html).toContain('btn-soft');
    expect(html).toContain('btn-ghost');
    expect(html).toContain(whatsappHref('9175550199', `${text}\n${url}`));
    expect(html).toContain('https://wa.me/19175550199?text=');
    expect(html).not.toContain('https://wa.me/9175550199?');
    expect(html).toMatch(/sms:9175550199[?&]body=/);
    expect(html).not.toContain('Open in Messages');
  });

  it('keeps Mail as the primary email action', () => {
    const html = renderToStaticMarkup(createElement(ShareActions, {
      contact: 'riley@example.com',
      subject: 'Homebook invite',
      text: 'Riley invited you.',
      url: 'https://example.test/#/invite/tok',
    }));
    expect(html).toContain('data-testid="share-email"');
    expect(html).toContain('Open in Mail');
    expect(html).not.toContain('data-testid="share-whatsapp"');
    expect(html).toContain('Copy link');
  });

  it('keeps phone share buttons on one line', () => {
    const html = renderToStaticMarkup(createElement(ShareActions, {
      contact: '9175550199',
      subject: 'Homebook invite',
      text: 'Riley invited you.',
      url: 'https://example.test/#/invite/tok',
    }));
    expect(html).toContain('share-actions-row');
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    expect(css).toContain('.share-actions-row { flex-wrap: nowrap; gap: 6px; }');
    expect(css).toMatch(/\.share-actions-row \.btn[\s\S]*white-space: nowrap/);
    expect(css).toContain('.channel-toggle .chip-button { flex: 1 1 0; white-space: nowrap; padding: 0 8px; font-size: 13px; }');
  });
});
