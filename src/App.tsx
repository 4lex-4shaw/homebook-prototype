import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AppFeedback } from './components/AppFeedback';
import { FeedbackThanks } from './components/FeedbackThanks';
import { Shell } from './components/Shell';
import { NotFound, ToastProvider } from './components/ui';
import { FlowProvider } from './lib/useFlowStep';
import { ALEX_ID, HOME_CLIENT_ID, HOME_STORAGE_KEY, STORAGE_KEY, emptyHomeState, freshState, loadState } from './data/load';
import { HomeSync } from './lib/homeSync';
import { acceptInvites, listAccountHomes, pickInvitedProviderHome } from './lib/account';
import { HouseholdProvider, useHousehold } from './lib/householdContext';
import { loadHomeState, readMeta } from './lib/householdCache';
import { inviteThreadPath } from './lib/inbox';
import { supabase } from './lib/supabaseClient';
import { StoreProvider } from './lib/store';
import { BackupPage, Onboarding, RecoverPage, ResetPasswordPage, SetPasswordPage } from './pages/onboarding';
import { ConfirmYesPage } from './pages/confirmYes';

const SearchPage = lazy(() => import('./pages/find').then((mod) => ({ default: mod.SearchPage })));
const NotificationsPage = lazy(() => import('./pages/find').then((mod) => ({ default: mod.NotificationsPage })));
const HomeSwitch = lazy(() => import('./pages/home').then((mod) => ({ default: mod.HomeSwitch })));
const ExportPage = lazy(() => import('./pages/house').then((mod) => ({ default: mod.ExportPage })));
const PacketPage = lazy(() => import('./pages/house').then((mod) => ({ default: mod.PacketPage })));
const SharePage = lazy(() => import('./pages/house').then((mod) => ({ default: mod.SharePage })));
const KnowledgeItem = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.KnowledgeItem })));
const KnowledgeList = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.KnowledgeList })));
const KnowledgeProposals = lazy(() => import('./pages/knowledge').then((mod) => ({ default: mod.KnowledgeProposals })));
const MessagesPage = lazy(() => import('./pages/messages').then((mod) => ({ default: mod.MessagesPage })));
const ThreadPage = lazy(() => import('./pages/messages').then((mod) => ({ default: mod.ThreadPage })));
const JoinRequestsPage = lazy(() => import('./pages/joinRequests').then((mod) => ({ default: mod.JoinRequestsPage })));
const BookPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.BookPage })));
const ProviderPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.ProviderPage })));
const ProvidersPage = lazy(() => import('./pages/people').then((mod) => ({ default: mod.ProvidersPage })));
const ProviderFormPage = lazy(() => import('./pages/providerForm').then((mod) => ({ default: mod.ProviderFormPage })));
const CalendarPage = lazy(() => import('./pages/calendar').then((mod) => ({ default: mod.CalendarPage })));
const VisitPage = lazy(() => import('./pages/visits').then((mod) => ({ default: mod.VisitPage })));
const VisitsPage = lazy(() => import('./pages/visits').then((mod) => ({ default: mod.VisitsPage })));

const ReviewPage = lazy(() => import('./pages/review').then((mod) => ({ default: mod.ReviewPage })));
const VoicePage = lazy(() => import('./pages/voice').then((mod) => ({ default: mod.VoicePage })));
const SpToday = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpToday })));
const SpSchedule = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpSchedule })));
const SpClients = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpClients })));
const SpClient = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpClient })));
const SpPayments = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpPayments })));
const SpGate = lazy(() => import('./pages/work').then((mod) => ({ default: mod.SpGate })));

export default function App() {
  return (
    <HashRouter>
      <HouseholdProvider>
        <AppRoutes />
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

function InviteArrival() {
  const { openAccountHome, mode } = useHousehold();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!wantsInvite()) return;
    let cancel = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const { data } = await supabase.auth.getSession();
        if (cancel || !data.session) return;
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

function AppRoutes() {
  const { mode, epoch } = useHousehold();
  if (mode === 'choose') {
    return (
      <ToastProvider>
        <FlowProvider>
          <InviteArrival />
          <main>
          <Routes>
            <Route path="/yes/:token" element={<ConfirmYesPage />} />
            <Route path="/review" element={<Suspense fallback={<p className="muted">Loading…</p>}><ReviewPage /></Suspense>} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/set-password" element={<SetPasswordPage />} />
            <Route path="/recover/:code" element={<RecoverPage />} />
            <Route path="*" element={<Onboarding />} />
          </Routes>
          </main>
          <AppFeedback dock="page" />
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
              initial: loadHomeState(),
              storageKey: HOME_STORAGE_KEY,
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
        <Routes>
          <Route path="/yes/:token" element={<ConfirmYesPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/set-password" element={<SetPasswordPage />} />
          <Route path="/recover/:code" element={<RecoverPage />} />
          <Route element={<Shell />}>
            <Route path="/" element={<HomeSwitch />} />
            <Route path="/backup" element={<BackupPage />} />
            <Route path="/join-requests" element={<JoinRequestsPage />} />
            <Route path="/knowledge" element={<KnowledgeList />} />
            <Route path="/knowledge/new" element={<KnowledgeItem />} />
            <Route path="/knowledge/proposals" element={<KnowledgeProposals />} />
            <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            <Route path="/packet/:kind" element={<PacketPage />} />
            <Route path="/share" element={<SharePage />} />
            <Route path="/export" element={<ExportPage />} />
            <Route path="/visits" element={<VisitsPage />} />
            <Route path="/visits/:id" element={<VisitPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/:threadId" element={<ThreadPage />} />
            <Route path="/book/:spId" element={<BookPage />} />
            <Route path="/providers" element={<ProvidersPage />} />
            <Route path="/providers/new" element={<ProviderFormPage />} />
            <Route path="/providers/:spId/edit" element={<ProviderFormPage />} />
            <Route path="/providers/:spId" element={<ProviderPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/review" element={<Suspense fallback={<p className="muted">Loading…</p>}><ReviewPage /></Suspense>} />
            <Route path="/voice" element={<Suspense fallback={<p className="muted">Loading…</p>}><VoicePage /></Suspense>} />
            <Route path="/voice/:spId" element={<Suspense fallback={<p className="muted">Loading…</p>}><VoicePage /></Suspense>} />
            <Route path="/sp" element={<Suspense fallback={<p className="muted">Loading…</p>}><SpGate><SpToday /></SpGate></Suspense>} />
            <Route path="/sp/schedule" element={<Suspense fallback={<p className="muted">Loading…</p>}><SpGate><SpSchedule /></SpGate></Suspense>} />
            <Route path="/sp/clients" element={<Suspense fallback={<p className="muted">Loading…</p>}><SpGate><SpClients /></SpGate></Suspense>} />
            <Route path="/sp/clients/:clientId" element={<Suspense fallback={<p className="muted">Loading…</p>}><SpGate><SpClient /></SpGate></Suspense>} />
            <Route path="/sp/payments" element={<Suspense fallback={<p className="muted">Loading…</p>}><SpGate><SpPayments /></SpGate></Suspense>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </StoreProvider>
  );
}
