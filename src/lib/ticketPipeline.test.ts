import { describe, expect, it } from 'vitest';
import { decisionRow } from './feedbackSync';
import { isOpenTicketStatus, openTicketLabel, previewScreen, productionScreen, queueSection, ticketBranch, ticketListLabel, ticketShortId, ticketShortIds, ticketStatusLabel } from './ticketPipeline';

describe('ticket pipeline', () => {
  it('names the branch and preview from the first 8 characters', () => {
    expect(ticketShortId('ccf16b62-1111-2222-3333-444444444444')).toBe('ccf16b62');
    expect(ticketBranch('ccf16b62-1111-2222-3333-444444444444')).toBe('ticket/ccf16b62');
    expect(productionScreen('/knowledge/kb-door')).toBe('https://4lex-4shaw.github.io/homebook-prototype/#/knowledge/kb-door');
    expect(previewScreen('ccf16b62', '/knowledge/kb-door')).toBe(
      'https://4lex-4shaw.github.io/homebook-prototype/preview/ccf16b62/#/knowledge/kb-door',
    );
  });

  it('sorts tickets into the review queues and ignores stray refs', () => {
    expect(queueSection('pending')).toBe('needs');
    expect(queueSection('approved')).toBe('working');
    expect(queueSection('in_progress')).toBe('working');
    expect(queueSection('preview_ready')).toBe('ready');
    expect(queueSection('shipped')).toBe('shipped');
    expect(queueSection('discarded')).toBe('closed');
    expect(ticketShortIds(['refs/remotes/origin/main', 'refs/remotes/origin/ticket/demo', 'refs/heads/ticket/ccf16b62', 'ticket/../x'])).toEqual([
      'ccf16b62',
      'demo',
    ]);
  });

  it('counts unfinished tickets and names the list a person can open', () => {
    expect(isOpenTicketStatus('pending')).toBe(true);
    expect(isOpenTicketStatus('approved')).toBe(true);
    expect(isOpenTicketStatus('reopened')).toBe(true);
    expect(isOpenTicketStatus('shipped')).toBe(false);
    expect(isOpenTicketStatus('disapproved')).toBe(false);
    expect(isOpenTicketStatus('discarded')).toBe(false);
    expect(openTicketLabel(17)).toBe('17 open tickets');
    expect(openTicketLabel(1)).toBe('1 open ticket');
    expect(ticketListLabel('none', 17)).toBeNull();
    expect(ticketListLabel('all', 17)).toBe('17 open tickets');
    expect(ticketListLabel('own', 0)).toBe('Your tickets');
    expect(ticketListLabel('all', 0)).toBe('Review tickets');
    expect(ticketStatusLabel('pending')).toBe('Open');
    expect(ticketStatusLabel('shipped')).toBe('Shipped');
  });

  it('writes a ship request without an id column', () => {
    const row = decisionRow('ccf16b62-1111-2222-3333-444444444444', 'ship_requested', '  Looks right  ');
    expect(row).toEqual({ ticket_id: 'ccf16b62-1111-2222-3333-444444444444', decision: 'ship_requested', note: 'Looks right' });
    expect(row).not.toHaveProperty('id');
    expect(decisionRow('ccf16b62-1111-2222-3333-444444444444', 'changes_requested', 'Move the button')).toMatchObject({
      decision: 'changes_requested',
      note: 'Move the button',
    });
  });
});
