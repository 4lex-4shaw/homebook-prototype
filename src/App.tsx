import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppFeedback } from './components/AppFeedback';
import { FeedbackThanks } from './components/FeedbackThanks';
import { Shell } from './components/Shell';
import { SignedOutFrame } from './components/SignedOutFrame';
import { NotFound, ToastProvider } from './components/ui';
import { FlowProvider } from './lib/useFlowStep';
import { ALEX_ID, HOME_CLIENT_ID, STORAGE_KEY, emptyHomeState, freshState, loadState } from './data/load';
import { HomeSync } from './lib/homeSync';
import { acceptInvites, listAccountHomes, pickInvitedProviderHome } from './lib/account';
import { clearStaleDeletedUserSession } from './lib/staleSession';
import { magicInviteHasEnded } from './lib/inviteRemote';
import { HouseholdProvider, useHousehold } from './lib/householdContext';
import { OwnerSetupGate } from './components/OwnerSetupGate';
import { ConfirmedEmailGate } from './components/ConfirmedEmailGate';
import { SessionWatch } from './components/SessionWatch';
import { homeStoreBoot, readMeta } from './lib/householdCache';
import { inviteThreadPath } from './lib/inbox';
import { clearPendingInvite, inviteAlreadyJoined, pendingInvitePath, readPendingInvite } from './lib/pendingInvite';
import { pendingProviderInvitePath, readPendingProviderInvite } from './lib/pendingProviderInvite';
import { clearEndedSavedProviderInvite, peekSavedProviderInvite } from './lib/pendingProviderInviteCheck';
import { refreshOwnerSetupPending } from './lib/ownerSetup';
import { currentMembershipRole, findAccountHome } from './lib/roleView';
import { supabase } from './lib/supabaseClient';
import { StoreProvider, useStore } from './lib/store';
import { MY_HOME_PATH, myHomePath } from './lib/myHome';
import { BackupPage, Onboarding, RecoverPage, ResetPasswordPage, SetPasswordPage } from './pages/onboarding';
import { RestoreHandoffPage } from './pages/restoreHandoff';
import { AddHomePage } from './pages/welcome';
import { InvitePersonPage } from './pages/invitePerson';
import {
  HomeProfilePage,
  HouseholdPage,
  InviteHubPage,
  InviteQrPage,
  CancelFeePage,
  ClockOutInvoicePage,
  DraftInvoicePage,
  InvoicePage,
  PaidInvoicePage,
  PayInvoicePage,
  PayoutGatePage,
  PushInvoicePage,
  ReceiptScanPage,
  NotifySettingsPage,
  PhotoPickerPage,
  ProfilePage,
  ProviderProfileSelfPage,
  ReferralsPage,
  RemoveProviderPage,
  ScanInvitePage,
  VisibilityPage,
  WalletPage,
  ProposeTimePage,
} from './pages/v3';
import { WalletHandlesPage } from './pages/walletHandles';
import { AnnotatePhotoPage, CancelAppointmentPage, ConfirmAppointmentPage, FeedbackPage, RequestReschedulePage, VideoWalkthroughPage, VoiceMessagePage } from './pages/day1';
import { HelperInvitePage } from './pages/helperInvite';
import { ProviderInviteCapturePage } from './pages/providerInviteCapture';
import { VendorPassOwnerPage, VendorPassPublicPage } from './pages/vendorPass';
import { ConfirmYesPage } from './pages/confirmYes';
import { PrivacyPage, TermsPage } from './pages/legal';
import { devReviewEnabled } from './lib/devReview';

const SearchPage = lazy(() => import('./pages/find').then((mod) => ({ default: mod.SearchPage })));
const NotificationsPage = lazy(() => import('./pages/find').then((mod) => ({ default: mod.NotificationsPage })));
const HomeSwitch = lazy(() => import('./pages/home').then((mod) => ({ default: mod.HomeSwitch })));
const PacketPage = lazy(() => import('./pages/house').then((mod) => ({ default: mod.PacketPage })));
const HouseHome = lazy(() => import('./pages/houseHome').then((mod) => ({ default: mod.HouseHome })));
const HousePrintPage = lazy(() => import('./pages/housePrint').then((mod) => ({ default: mod.HousePrintPage })));
const EmergencyPage = lazy(() => import('./pages/emergency').then((mod) => ({ default: mod.EmergencyPage })));
const KnowledgeItem = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.KnowledgeItem })));
const DictateNotePage = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.DictateNotePage })));
const KnowledgeProposals = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.KnowledgeProposals })));
const MessagesPage = lazy(() => import('./pages/messages').then((mod) => ({ default: mod.MessagesPage })));
const ThreadPage = lazy(() => import('./pages/messages').then((mod) => ({ default: mod.ThreadPage })));
const JoinRequestsPage = lazy(() => import('./pages/joinRequests').then((mod) => ({ default: mod.JoinRequestsPage })));
const BookPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.BookPage })));
const ProviderPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.ProviderPage })));
const ProvidersPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.ProvidersPage })));
const ProviderFormPage = lazy(() => import('./pages/providerForm').then((mod) => ({ default: mod.ProviderFormPage })));
const SchedulePage = lazy(() => import('./pages/schedule').then((mod) => ({ default: mod.SchedulePage })));
const VisitPage = lazy(() => import('./pages/visits').then((mod) => ({ default: mod.VisitPage })));
const SettingsPage = lazy(() => import('./pages/settings').then((mod) => ({ default: mod.SettingsPage })));

const ReviewPage = lazy(() => import('./pages/review').then((mod) => ({ default: mod.ReviewPage })));
const SpToday = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpToday })));
const SpSchedule = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpSchedule })));
const SpClients = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpClients })));
const SpClient = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpClient })));
const SpPayments = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpPayments })));
const SpGate = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpGate })));

function NoteRedirect() {
  const { id = '' } = useParams();
  return <Navigate to={id ? `/knowledge/${id}` : MY_HOME_PATH} replace />;
}

function MyHomeRedirect() {
  const [params] = useSearchParams();
  const query = params.toString();
  return <Navigate to={myHomePath(query)} replace />;
}

function ShortInviteRedirect() {
  const { token = '' } = useParams();
  return <Navigate to={token ? `/invite/${token}` : '/invite'} replace />;
}

function PendingInviteRedirect() {
  const pending = readPendingInvite();
  if (pending) return <Navigate to={pendingInvitePath(pending)} replace />;
  return <HelperInvitePage />;
}

function ReviewGate() {
  if (!devReviewEnabled()) return <NotFound />;
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <ReviewPage />
    </Suspense>
  );
}

function PublicLegalRoutes() {
  const location = useLocation();
  if (location.pathname === '/privacy') return <PrivacyPage />;
  if (location.pathname === '/terms') return <TermsPage />;
  return null;
}

function GatedApp() {
  const location = useLocation();
  if (location.pathname === '/privacy' || location.pathname === '/terms') {
    return <PublicLegalRoutes />;
  }
  return (
    <>
      <SessionWatch />
      <ConfirmedEmailGate>
        <OwnerSetupGate />
        <AppRoutes />
      </ConfirmedEmailGate>
    </>
  );
}

export default function App() {
  return (
    <HashRouter>
      <HouseholdProvider>
        <GatedApp />
      </HouseholdProvider>
    </HashRouter>
  );
}

function wantsInvite(): boolean {
  if (new URLSearchParams(window.location.search).get('next') === 'invite') return true;
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(hashQuery).get('next') === 'invite';
}

function clearInviteFlag() {
  const url = new URL(window.location.href);
  url.searchParams.delete('next');
  const [hashPath, hashQuery = ''] = url.hash.split('?');
  const hashParams = new URLSearchParams(hashQuery);
  hashParams.delete('next');
  const nextQuery = hashParams.toString();
  const hash = nextQuery ? `${hashPath}?${nextQuery}` : hashPath;
  window.history.replaceState({}, '', `${url.pathname}${url.search}${hash}`);
}

export function InviteArrival() {
  const { openAccountHome, mode } = useHousehold();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const pending = readPendingInvite();
    const pendingProvider = readPendingProviderInvite();
    if (!wantsInvite() && !pending && !pendingProvider) return;
    let cancel = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        await clearStaleDeletedUserSession();
        const { data } = await supabase.auth.getSession();
        if (cancel || !data.session) return;
        if (pendingProvider) {
          const checked = await peekSavedProviderInvite(pendingProvider);
          if (cancel) return;
          if (checked?.ended) {
            await clearEndedSavedProviderInvite();
          }
          const stillPending = readPendingProviderInvite();
          const confirmed = stillPending ? await peekSavedProviderInvite(stillPending) : null;
          if (cancel) return;
          if (!stillPending || !confirmed?.valid || (confirmed.expiresAt != null && Date.now() >= confirmed.expiresAt)) {
            /* Wait for a confirmed, unexpired QR result before opening the capture page. */
          } else if (await refreshOwnerSetupPending().catch(() => false)) {
            return;
          } else if (!location.pathname.startsWith('/provider-invite/')) {
            navigate(pendingProviderInvitePath(stillPending), { replace: true });
            return;
          }
        }
        if (pending) {
          if (inviteAlreadyJoined(pending)) {
            clearPendingInvite();
            return;
          }
          if (location.pathname.startsWith('/invite/')) {
            return;
          }
          if (await magicInviteHasEnded(pending)) {
            if (cancel) return;
            clearPendingInvite();
            const homes = await listAccountHomes();
            if (cancel) return;
            const meta = readMeta();
            const home = findAccountHome(homes, { id: meta?.homeId, role: currentMembershipRole(meta) })
              ?? homes.find((row) => row.role === 'co_owner')
              ?? homes[0];
            if (!home) return;
            const alreadyOpen = mode === 'home' && meta?.homeId === home.id && currentMembershipRole(meta) === home.role;
            if (!alreadyOpen) await openAccountHome(home);
            if (cancel) return;
            if (location.pathname.startsWith('/invite/')) {
              navigate(home.role === 'provider' ? '/sp' : '/', { replace: true });
            }
            return;
          }
          if (cancel) return;
          if (wantsInvite()) clearInviteFlag();
          if (!location.pathname.startsWith('/invite/')) navigate(pendingInvitePath(pending), { replace: true });
          return;
        }
        if (!wantsInvite()) return;
        const accepted = await acceptInvites();
        if (cancel) return;
        const homes = await listAccountHomes();
        if (cancel) return;
        const home = pickInvitedProviderHome(homes, accepted);
        if (!home?.sp_id) return;
        const meta = readMeta();
        const open = mode === 'home' && meta?.homeId === home.id && meta.role === 'provider';
        if (!open) await openAccountHome(home);
        if (cancel) return;
        clearInviteFlag();
        navigate(inviteThreadPath(home.sp_id), { replace: true });
      })().catch(() => undefined);
    }, 0);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [mode, navigate, openAccountHome, location.pathname, location.search, location.hash]);
  return null;
}

function VisitSaveNotice() {
  const { visitSaveError, retryVisitSave } = useStore();
  if (!visitSaveError) return null;
  return (
    <div className="notice notice-bad" role="alert" data-testid="visit-save-retry">
      <p style={{ margin: 0 }}>{visitSaveError}</p>
      <button type="button" className="btn btn-small" onClick={() => void retryVisitSave()}>
        Try again
      </button>
    </div>
  );
}

function AppRoutes() {
  const { mode, epoch } = useHousehold();
  if (mode === 'choose') {
    return (
      <ToastProvider>
        <FlowProvider>
          <InviteArrival />
          <SignedOutFrame>
          <Routes>
            <Route path="/yes/:token" element={<ConfirmYesPage />} />
            <Route path="/review" element={<ReviewGate />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/restore-handoff" element={<RestoreHandoffPage />} />
            <Route path="/set-password" element={<SetPasswordPage />} />
            <Route path="/recover/:code" element={<RecoverPage />} />
            <Route path="/pass/:token" element={<VendorPassPublicPage />} />
            <Route path="/invite/:token" element={<HelperInvitePage />} />
            <Route path="/i/:token" element={<ShortInviteRedirect />} />
            <Route path="/invite" element={<PendingInviteRedirect />} />
            <Route path="/provider-invite/:token" element={<ProviderInviteCapturePage />} />
            <Route path="/scan" element={<ScanInvitePage />} />
            <Route path="/add-home" element={<AddHomePage />} />
            <Route path="/feedback" element={<FeedbackPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="*" element={<Onboarding />} />
          </Routes>
          </SignedOutFrame>
          <div className="desktop-only"><AppFeedback dock="page" /></div>
          <FeedbackThanks />
        </FlowProvider>
      </ToastProvider>
    );
  }
  const home = mode === 'home';
  return (
    <StoreProvider
      key={`${mode}-${epoch}`}
      boot={
        home
          ? {
              ...homeStoreBoot(),
              fresh: emptyHomeState,
              trackUpdates: true,
              clientId: HOME_CLIENT_ID,
            }
          : {
              initial: loadState(),
              storageKey: STORAGE_KEY,
              fresh: freshState,
              trackUpdates: false,
              clientId: ALEX_ID,
            }
      }
    >
      <ToastProvider>
        <InviteArrival />
        {home ? <HomeSync /> : null}
        <VisitSaveNotice />
        <Routes>
          <Route element={<Shell />}>
            <Route path="/yes/:token" element={<ConfirmYesPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/restore-handoff" element={<RestoreHandoffPage />} />
            <Route path="/set-password" element={<SetPasswordPage />} />
            <Route path="/recover/:code" element={<RecoverPage />} />
            <Route path="/pass/:token" element={<VendorPassPublicPage />} />
            <Route path="/add-home" element={<AddHomePage />} />
            <Route path="/invite/:token" element={<HelperInvitePage />} />
            <Route path="/i/:token" element={<ShortInviteRedirect />} />
            <Route path="/invite" element={<PendingInviteRedirect />} />
            <Route path="/provider-invite/:token" element={<ProviderInviteCapturePage />} />
            <Route path="/scan" element={<ScanInvitePage />} />
            <Route path="/receipt-scan" element={<ReceiptScanPage />} />
            <Route path="/" element={<HomeSwitch />} />
            <Route path="/backup" element={<BackupPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/household" element={<HouseholdPage />} />
            <Route path="/home-profile" element={<HomeProfilePage />} />
            <Route path="/photo" element={<PhotoPickerPage />} />
            <Route path="/invite-hub" element={<InviteHubPage />} />
            <Route path="/invite-person" element={<InvitePersonPage />} />
            <Route path="/invite-qr" element={<InviteQrPage />} />
            <Route path="/visibility" element={<VisibilityPage />} />
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/wallet/handles" element={<WalletHandlesPage />} />
            <Route path="/invoice/:id/pay" element={<PayInvoicePage />} />
            <Route path="/invoice/:id/paid" element={<PaidInvoicePage />} />
            <Route path="/invoice/:id" element={<InvoicePage />} />
            <Route path="/clock-out" element={<ClockOutInvoicePage />} />
            <Route path="/invoice-draft" element={<DraftInvoicePage />} />
            <Route path="/annotate" element={<AnnotatePhotoPage />} />
            <Route path="/walkthrough" element={<VideoWalkthroughPage />} />
            <Route path="/voice-message" element={<VoiceMessagePage />} />
            <Route path="/confirm-visit" element={<ConfirmAppointmentPage />} />
            <Route path="/reschedule" element={<RequestReschedulePage />} />
            <Route path="/cancel-visit" element={<CancelAppointmentPage />} />
            <Route path="/feedback" element={<FeedbackPage />} />
            <Route path="/payout-gate" element={<PayoutGatePage />} />
            <Route path="/invoice-push" element={<PushInvoicePage />} />
            <Route path="/cancel-fee" element={<CancelFeePage />} />
            <Route path="/notify-settings" element={<NotifySettingsPage />} />
            <Route path="/referrals" element={<ReferralsPage />} />
            <Route path="/sp/profile" element={<ProviderProfileSelfPage />} />
            <Route path="/provider-card/:shareCode" element={<ProviderProfileSelfPage />} />
            <Route path="/providers/:spId/remove" element={<RemoveProviderPage />} />
            <Route path="/join-requests" element={<JoinRequestsPage />} />
            <Route path="/vendor-pass" element={<VendorPassOwnerPage />} />
            <Route path="/house" element={<HouseHome />} />
            <Route path="/home" element={<MyHomeRedirect />} />
            <Route path="/my-home" element={<MyHomeRedirect />} />
            <Route path="/today" element={<Navigate to="/" replace />} />
            <Route path="/house/print" element={<HousePrintPage />} />
            <Route path="/emergency" element={<EmergencyPage />} />
            <Route path="/knowledge" element={<MyHomeRedirect />} />
            <Route path="/packet" element={<MyHomeRedirect />} />
            <Route path="/knowledge/new" element={<KnowledgeItem />} />
            <Route path="/knowledge/dictate" element={<DictateNotePage />} />
            <Route path="/knowledge/proposals" element={<KnowledgeProposals />} />
            <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            <Route path="/note/:id" element={<NoteRedirect />} />
            <Route path="/packet/:kind" element={<PacketPage />} />
            <Route path="/share" element={<Navigate to="/people" replace />} />
            <Route path="/export" element={<Navigate to="/settings" replace />} />
            <Route path="/visits" element={<Navigate to="/schedule" replace />} />
            <Route path="/visits/:id" element={<VisitPage />} />
            <Route path="/calendar" element={<Navigate to="/schedule" replace />} />
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/:threadId" element={<ThreadPage />} />
            <Route path="/propose/:threadId" element={<ProposeTimePage />} />
            <Route path="/book/:spId" element={<BookPage />} />
            <Route path="/people" element={<ProvidersPage />} />
            <Route path="/providers" element={<Navigate to="/people" replace />} />
            <Route path="/providers/new" element={<ProviderFormPage />} />
            <Route path="/providers/:spId/edit" element={<ProviderFormPage />} />
            <Route path="/providers/:spId" element={<ProviderPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/review" element={<ReviewGate />} />
            <Route path="/voice" element={<Navigate to="/knowledge/new" replace />} />
            <Route path="/voice/:spId" element={<Navigate to="/knowledge/new" replace />} />
            <Route path="/sp" element={<Suspense fallback={<div className="skeleton" aria-busy="true" />}><SpGate><SpToday /></SpGate></Suspense>} />
            <Route path="/sp/schedule" element={<Suspense fallback={<div className="skeleton" aria-busy="true" />}><SpGate><SpSchedule /></SpGate></Suspense>} />
            <Route path="/sp/homes" element={<Suspense fallback={<div className="skeleton" aria-busy="true" />}><SpGate><SpClients /></SpGate></Suspense>} />
            <Route path="/sp/clients" element={<Navigate to="/sp/homes" replace />} />
            <Route path="/sp/clients/:clientId" element={<Suspense fallback={<div className="skeleton" aria-busy="true" />}><SpGate><SpClient /></SpGate></Suspense>} />
            <Route path="/sp/payments" element={<Suspense fallback={<div className="skeleton" aria-busy="true" />}><SpGate><SpPayments /></SpGate></Suspense>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </StoreProvider>
  );
}
