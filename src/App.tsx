import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppFeedback } from './components/AppFeedback';
import { FeedbackThanks } from './components/FeedbackThanks';
import { Shell } from './components/Shell';
import { NotFound, ToastProvider } from './components/ui';
import { FlowProvider } from './lib/useFlowStep';
import { ALEX_ID, HOME_CLIENT_ID, HOME_STORAGE_KEY, STORAGE_KEY, emptyHomeState, freshState, loadState } from './data/load';
import { HomeSync } from './lib/homeSync';
import { HouseholdProvider, useHousehold } from './lib/householdContext';
import { loadHomeState } from './lib/householdCache';
import { StoreProvider } from './lib/store';
import { SearchPage, NotificationsPage } from './pages/find';
import { HomeSwitch } from './pages/home';
import { ExportPage, PacketPage, SharePage } from './pages/house';
import { KnowledgeItem, KnowledgeList, KnowledgeProposals } from './pages/knowledge';
import { MessagesPage, ThreadPage } from './pages/messages';
import { BackupPage, Onboarding, RecoverPage } from './pages/onboarding';
import { BookPage, ProviderPage, ProvidersPage } from './pages/people';
import { ProviderFormPage } from './pages/providerForm';
import { CalendarPage } from './pages/calendar';
import { VisitPage, VisitsPage } from './pages/visits';
import { ConfirmYesPage } from './pages/confirmYes';
import { ReviewPage } from './pages/review';
import { VoicePage } from './pages/voice';
import { SpClient, SpClients, SpGate, SpPayments, SpSchedule, SpToday } from './pages/work';

export default function App() {
  return (
    <HashRouter>
      <HouseholdProvider>
        <AppRoutes />
      </HouseholdProvider>
    </HashRouter>
  );
}

function AppRoutes() {
  const { mode, epoch } = useHousehold();
  if (mode === 'choose') {
    return (
      <ToastProvider>
        <FlowProvider>
          <Routes>
            <Route path="/yes/:token" element={<ConfirmYesPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/recover/:code" element={<RecoverPage />} />
            <Route path="*" element={<Onboarding />} />
          </Routes>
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
        {home ? <HomeSync /> : null}
        <Routes>
          <Route path="/yes/:token" element={<ConfirmYesPage />} />
          <Route path="/recover/:code" element={<RecoverPage />} />
          <Route element={<Shell />}>
            <Route path="/" element={<HomeSwitch />} />
            <Route path="/backup" element={<BackupPage />} />
            <Route path="/knowledge" element={<KnowledgeList />} />
            <Route path="/knowledge/new" element={<KnowledgeItem />} />
            <Route path="/knowledge/proposals" element={<KnowledgeProposals />} />
            <Route path="/voice" element={<VoicePage />} />
            <Route path="/voice/:spId" element={<VoicePage />} />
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
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/sp" element={<SpGate><SpToday /></SpGate>} />
            <Route path="/sp/schedule" element={<SpGate><SpSchedule /></SpGate>} />
            <Route path="/sp/clients" element={<SpGate><SpClients /></SpGate>} />
            <Route path="/sp/clients/:clientId" element={<SpGate><SpClient /></SpGate>} />
            <Route path="/sp/payments" element={<SpGate><SpPayments /></SpGate>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </StoreProvider>
  );
}
