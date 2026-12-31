export interface FlowRoute {
  path: string;
  flow: string;
  step: string;
  screen: string;
}

export interface FlowMatch {
  flow: string;
  step: string;
  screen: string;
  entityIds: Record<string, string>;
}

export interface ResolvedFlow extends FlowMatch {
  routeFlow: string;
  routeStep: string;
  routeScreen: string;
  overlay: string | null;
}

export interface OverlayStep {
  step: string;
  screen: string;
  flow?: string;
}

/** Every App route. A test fails if App.tsx and this list drift, or if flow/step/screen is blank. */
export const FLOW_ROUTES: FlowRoute[] = [
  { path: '/', flow: 'home', step: 'dashboard', screen: 'CustomerHome' },
  { path: '/backup', flow: 'account', step: 'backup', screen: 'BackupPage' },
  { path: '/vendor-pass', flow: 'invites', step: 'vendor-pass', screen: 'VendorPassOwnerPage' },
  { path: '/profile', flow: 'account', step: 'profile', screen: 'ProfilePage' },
  { path: '/household', flow: 'account', step: 'household', screen: 'HouseholdPage' },
  { path: '/home-profile', flow: 'account', step: 'home-profile', screen: 'HomeProfilePage' },
  { path: '/photo', flow: 'account', step: 'photo', screen: 'PhotoPickerPage' },
  { path: '/invite-hub', flow: 'invites', step: 'hub', screen: 'InviteHubPage' },
  { path: '/invite-person', flow: 'invites', step: 'person', screen: 'InvitePersonPage' },
  { path: '/invite-qr', flow: 'invites', step: 'qr', screen: 'InviteQrPage' },
  { path: '/scan', flow: 'invites', step: 'scan', screen: 'ScanInvitePage' },
  { path: '/visibility', flow: 'knowledge', step: 'visibility', screen: 'VisibilityPage' },
  { path: '/wallet', flow: 'payments', step: 'wallet', screen: 'WalletPage' },
  { path: '/wallet/handles', flow: 'payments', step: 'handles', screen: 'WalletHandlesPage' },
  { path: '/invoice/:id', flow: 'payments', step: 'invoice', screen: 'InvoicePage' },
  { path: '/invoice/:id/pay', flow: 'payments', step: 'pay', screen: 'PayInvoicePage' },
  { path: '/invoice/:id/paid', flow: 'payments', step: 'paid', screen: 'PaidInvoicePage' },
  { path: '/clock-out', flow: 'payments', step: 'clock-out', screen: 'ClockOutInvoicePage' },
  { path: '/invoice-draft', flow: 'payments', step: 'draft', screen: 'DraftInvoicePage' },
  { path: '/receipt-scan', flow: 'payments', step: 'receipt', screen: 'ReceiptScanPage' },
  { path: '/annotate', flow: 'knowledge', step: 'annotate', screen: 'AnnotatePhotoPage' },
  { path: '/walkthrough', flow: 'knowledge', step: 'walkthrough', screen: 'VideoWalkthroughPage' },
  { path: '/voice-message', flow: 'inbox', step: 'voice-message', screen: 'VoiceMessagePage' },
  { path: '/confirm-visit', flow: 'booking', step: 'confirm', screen: 'ConfirmAppointmentPage' },
  { path: '/reschedule', flow: 'booking', step: 'reschedule', screen: 'RequestReschedulePage' },
  { path: '/cancel-visit', flow: 'booking', step: 'cancel', screen: 'CancelAppointmentPage' },
  { path: '/feedback', flow: 'account', step: 'feedback', screen: 'FeedbackPage' },
  { path: '/payout-gate', flow: 'payments', step: 'payout-gate', screen: 'PayoutGatePage' },
  { path: '/invoice-push', flow: 'payments', step: 'push', screen: 'PushInvoicePage' },
  { path: '/cancel-fee', flow: 'payments', step: 'cancel-fee', screen: 'CancelFeePage' },
  { path: '/notify-settings', flow: 'account', step: 'notify', screen: 'NotifySettingsPage' },
  { path: '/referrals', flow: 'account', step: 'referrals', screen: 'ReferralsPage' },
  { path: '/sp/profile', flow: 'provider-day', step: 'profile', screen: 'ProviderProfileSelfPage' },
  { path: '/provider-card/:shareCode', flow: 'provider-day', step: 'provider-card', screen: 'ProviderProfileSelfPage' },
  { path: '/providers/:spId/remove', flow: 'providers', step: 'remove', screen: 'RemoveProviderPage' },
  { path: '/join-requests', flow: 'account', step: 'join-requests', screen: 'JoinRequestsPage' },
  { path: '/recover/:code', flow: 'account', step: 'recover', screen: 'RecoverPage' },
  { path: '/reset-password', flow: 'account', step: 'reset-password', screen: 'ResetPasswordPage' },
  { path: '/restore-handoff', flow: 'account', step: 'restore-handoff', screen: 'RestoreHandoffPage' },
  { path: '/set-password', flow: 'account', step: 'set-password', screen: 'SetPasswordPage' },
  { path: '/house', flow: 'knowledge', step: 'house', screen: 'HouseHome' },
  { path: '/home', flow: 'knowledge', step: 'home-alias', screen: 'MyHomeRedirect' },
  { path: '/my-home', flow: 'knowledge', step: 'my-home-alias', screen: 'MyHomeRedirect' },
  { path: '/today', flow: 'home', step: 'today-alias', screen: 'TodayRedirect' },
  { path: '/house/print', flow: 'knowledge', step: 'house-print', screen: 'HousePrintPage' },
  { path: '/emergency', flow: 'knowledge', step: 'emergency', screen: 'EmergencyPage' },
  { path: '/knowledge', flow: 'knowledge', step: 'list', screen: 'MyHomeRedirect' },
  { path: '/packet', flow: 'knowledge', step: 'packet-alias', screen: 'MyHomeRedirect' },
  { path: '/knowledge/new', flow: 'knowledge', step: 'new-note', screen: 'KnowledgeItem' },
  { path: '/knowledge/dictate', flow: 'knowledge', step: 'dictate', screen: 'DictateNotePage' },
  { path: '/knowledge/proposals', flow: 'knowledge', step: 'provider-proposals', screen: 'KnowledgeProposals' },
  { path: '/knowledge/:id', flow: 'knowledge', step: 'note-detail', screen: 'KnowledgeItem' },
  { path: '/note/:id', flow: 'knowledge', step: 'note-redirect', screen: 'NoteRedirect' },
  { path: '/packet/:kind', flow: 'handoff', step: 'packet', screen: 'PacketPage' },
  { path: '/share', flow: 'handoff', step: 'share', screen: 'ShareRedirect' },
  { path: '/export', flow: 'handoff', step: 'export', screen: 'ExportRedirect' },
  { path: '/visits', flow: 'visits', step: 'list', screen: 'VisitsRedirect' },
  { path: '/visits/:id', flow: 'visits', step: 'detail', screen: 'VisitPage' },
  { path: '/calendar', flow: 'calendar', step: 'month', screen: 'CalendarRedirect' },
  { path: '/schedule', flow: 'calendar', step: 'schedule', screen: 'SchedulePage' },
  { path: '/messages', flow: 'messages', step: 'inbox', screen: 'MessagesPage' },
  { path: '/messages/:threadId', flow: 'messages', step: 'thread', screen: 'ThreadPage' },
  { path: '/propose/:threadId', flow: 'calendar', step: 'propose', screen: 'ProposeTimePage' },
  { path: '/book/:spId', flow: 'booking', step: 'pick-slot', screen: 'BookPage' },
  { path: '/people', flow: 'providers', step: 'list', screen: 'ProvidersPage' },
  { path: '/providers', flow: 'providers', step: 'legacy-list', screen: 'ProvidersRedirect' },
  { path: '/providers/new', flow: 'providers', step: 'add', screen: 'ProviderForm' },
  { path: '/providers/:spId/edit', flow: 'providers', step: 'edit', screen: 'ProviderForm' },
  { path: '/providers/:spId', flow: 'providers', step: 'profile', screen: 'ProviderPage' },
  { path: '/search', flow: 'search', step: 'results', screen: 'SearchPage' },
  { path: '/notifications', flow: 'notifications', step: 'list', screen: 'NotificationsPage' },
  { path: '/sp', flow: 'provider-day', step: 'today', screen: 'SpToday' },
  { path: '/sp/schedule', flow: 'provider-day', step: 'week', screen: 'SpSchedule' },
  { path: '/sp/homes', flow: 'provider-clients', step: 'list', screen: 'SpClients' },
  { path: '/sp/clients', flow: 'provider-clients', step: 'legacy-list', screen: 'HomesRedirect' },
  { path: '/sp/clients/:clientId', flow: 'provider-clients', step: 'client', screen: 'SpClient' },
  { path: '/sp/payments', flow: 'payments', step: 'list', screen: 'SpPayments' },
  { path: '/settings', flow: 'account', step: 'settings', screen: 'SettingsPage' },
  { path: '/privacy', flow: 'account', step: 'privacy', screen: 'PrivacyPage' },
  { path: '/terms', flow: 'account', step: 'terms', screen: 'TermsPage' },
  { path: '/review', flow: 'app-feedback', step: 'review-queue', screen: 'ReviewPage' },
  { path: '/voice', flow: 'voice-feedback', step: 'compose', screen: 'VoiceRedirect' },
  { path: '/voice/:spId', flow: 'voice-feedback', step: 'compose-for-provider', screen: 'VoiceRedirect' },
  { path: '/yes/:token', flow: 'booking', step: 'provider-yes', screen: 'ConfirmYes' },
  { path: '/pass/:token', flow: 'handoff', step: 'vendor-pass', screen: 'VendorPassPublicPage' },
  { path: '/add-home', flow: 'account', step: 'add-home', screen: 'AddHomePage' },
  { path: '/invite/:token', flow: 'account', step: 'magic-invite', screen: 'HelperInvitePage' },
  { path: '/provider-invite/:token', flow: 'invites', step: 'provider-invite-qr', screen: 'ProviderInviteCapturePage' },
  { path: '/i/:token', flow: 'account', step: 'magic-invite', screen: 'HelperInvitePage' },
  { path: '/invite', flow: 'account', step: 'magic-invite-open', screen: 'HelperInvitePage' },
  { path: '*', flow: 'system', step: 'not-found', screen: 'NotFound' },
];

export const OVERLAYS: Record<string, OverlayStep> = {
  'switch-persona': { flow: 'account', step: 'switch-persona', screen: 'PersonaDialog' },
  'reset-demo': { flow: 'account', step: 'reset-demo', screen: 'ResetDialog' },
  'delete-note': { flow: 'knowledge', step: 'confirm-delete', screen: 'DeleteNoteDialog' },
  'delete-task': { flow: 'knowledge', step: 'confirm-delete-task', screen: 'DeleteTaskDialog' },
  'reschedule-visit': { flow: 'visits', step: 'request-reschedule', screen: 'RescheduleDialog' },
  'cancel-visit': { flow: 'visits', step: 'confirm-cancel', screen: 'CancelVisitDialog' },
  'book-confirm': { flow: 'booking', step: 'confirm-slot', screen: 'SlotSheet' },
  'appointment-form': { flow: 'calendar', step: 'edit-event', screen: 'AppointmentForm' },
  'voice-record': { flow: 'voice-feedback', step: 'record', screen: 'VoiceCapture' },
  'voice-transcribe': { flow: 'voice-feedback', step: 'transcribe', screen: 'VoiceCapture' },
  'voice-review': { flow: 'voice-feedback', step: 'review', screen: 'VoiceCapture' },
  'app-feedback': { flow: 'app-feedback', step: 'compose', screen: 'AppFeedback' },
};

const NOT_FOUND: FlowMatch = {
  flow: 'system',
  step: 'not-found',
  screen: 'NotFound',
  entityIds: {},
};

function specificity(path: string): number {
  const parts = path.split('/').filter(Boolean);
  const staticParts = parts.filter((part) => !part.startsWith(':')).length;
  return staticParts * 10 + parts.length;
}

const compiled = [...FLOW_ROUTES]
  .filter((route) => route.path !== '*')
  .sort((a, b) => specificity(b.path) - specificity(a.path))
  .map((route) => {
    const names: string[] = [];
    const pattern = route.path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
      names.push(name);
      return '([^/]+)';
    });
    return { route, names, re: new RegExp(`^${pattern}$`) };
  });

export function matchFlow(pathname: string): FlowMatch | null {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname || '/';
  for (const entry of compiled) {
    const found = path.match(entry.re);
    if (!found) continue;
    const entityIds: Record<string, string> = {};
    entry.names.forEach((name, index) => {
      entityIds[name] = decodeURIComponent(found[index + 1] ?? '');
    });
    return { flow: entry.route.flow, step: entry.route.step, screen: entry.route.screen, entityIds };
  }
  return null;
}

export function resolveFlow(pathname: string, overlayId: string | null): ResolvedFlow {
  const route = matchFlow(pathname) ?? NOT_FOUND;
  const base: ResolvedFlow = {
    ...route,
    routeFlow: route.flow,
    routeStep: route.step,
    routeScreen: route.screen,
    overlay: null,
  };
  if (!overlayId) return base;
  const overlay = OVERLAYS[overlayId];
  if (!overlay?.step || !overlay.screen) throw new Error(`Unknown overlay step: ${overlayId}`);
  return {
    ...base,
    flow: overlay.flow ?? route.flow,
    step: overlay.step,
    screen: overlay.screen,
    overlay: overlayId,
  };
}
