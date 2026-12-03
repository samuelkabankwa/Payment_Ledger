import { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { DashboardView } from './components/DashboardView';
import { LeaderboardView } from './components/LeaderboardView';
import { WorkerListView } from './components/WorkerListView';
import { WorkerDetailView } from './components/WorkerDetailView';
import { QuickAddPaymentModal } from './components/QuickAddPaymentModal';
import { AddWorkerModal } from './components/AddWorkerModal';
import { TrainSmsModal } from './components/TrainSmsModal';
import { ShareModal } from './components/ShareModal';
import { DeviceSettingsModal } from './components/DeviceSettingsModal';
import { SafetyBanner } from './components/SafetyBanner';
import { isDeviceSetUp } from './data/device';
import { useDevice } from './state/DeviceContext';
import { onIncomingFile, type IncomingFile } from './native/sharedFiles';
import { ToastContainer, ToastMessage } from './components/Toast';
import { api } from './services/api';
import { Worker } from './types';

export default function App() {
  const [currentTab, setCurrentTab] = useState<'dashboard' | 'leaderboard' | 'workers'>('dashboard');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modals state
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickAddWorkerId, setQuickAddWorkerId] = useState<string | null>(null);
  const [isAddWorkerOpen, setIsAddWorkerOpen] = useState(false);
  const [workerToEdit, setWorkerToEdit] = useState<Worker | null>(null);
  const [isTrainModalOpen, setIsTrainModalOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [incomingFile, setIncomingFile] = useState<IncomingFile | null>(null);
  const [settingsMode, setSettingsMode] = useState<'closed' | 'open' | 'first-run'>('closed');
  const { canEdit } = useDevice();

  // First run: ask for a device name and role once.
  useEffect(() => {
    void isDeviceSetUp().then((done) => {
      if (!done) setSettingsMode((m) => (m === 'closed' ? 'first-run' : m));
    });
  }, []);

  // A share file opened with, or shared to, the phone app goes straight to its preview.
  useEffect(
    () =>
      onIncomingFile((incoming) => {
        setIncomingFile(incoming);
        setIsShareOpen(true);
      }),
    []
  );
  const [refreshKey, setRefreshKey] = useState(0);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info', message: string, title?: string) => {
      const newToast: ToastMessage = {
        id: `${Date.now()}-${Math.random()}`,
        type,
        message,
        title,
      };
      setToasts((prev) => [...prev, newToast]);
    },
    []
  );

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const loadWorkers = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.getWorkers();
      setWorkers(data);
    } catch (err: any) {
      showToast('error', err.message || 'Failed to load workers list.');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadWorkers();
  }, [loadWorkers]);

  const handleSelectTab = (tab: 'dashboard' | 'leaderboard' | 'workers') => {
    setCurrentTab(tab);
    setSelectedWorkerId(null);
  };

  const handleSelectWorker = (workerId: string) => {
    setSelectedWorkerId(workerId);
  };

  const handleBackToWorkers = () => {
    setSelectedWorkerId(null);
    setCurrentTab('workers');
    loadWorkers();
  };

  const handleOpenQuickAdd = (workerId?: string) => {
    setQuickAddWorkerId(workerId || null);
    setIsQuickAddOpen(true);
  };

  const handleOpenAddWorker = () => {
    setWorkerToEdit(null);
    setIsAddWorkerOpen(true);
  };

  const handleOpenEditWorker = (worker: Worker) => {
    setWorkerToEdit(worker);
    setIsAddWorkerOpen(true);
  };

  const handlePaymentSuccess = (msg: string) => {
    showToast('success', msg);
    setRefreshKey((k) => k + 1);
    loadWorkers();
  };

  const handleWorkerSaved = (msg: string) => {
    showToast('success', msg);
    setRefreshKey((k) => k + 1);
    loadWorkers();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Navigation */}
      <Navbar
        currentTab={selectedWorkerId ? 'workers' : currentTab}
        onSelectTab={handleSelectTab}
        onOpenQuickAdd={canEdit ? () => handleOpenQuickAdd() : undefined}
        onOpenTrainModal={canEdit ? () => setIsTrainModalOpen(true) : undefined}
        onOpenSettings={() => setSettingsMode('open')}
        onOpenShare={() => setIsShareOpen(true)}
      />

      {/* Backup reminder and storage warning */}
      <SafetyBanner refreshKey={refreshKey} onOpenShare={() => setIsShareOpen(true)} />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {selectedWorkerId ? (
          <WorkerDetailView
            key={`${selectedWorkerId}-${refreshKey}`}
            workerId={selectedWorkerId}
            onBack={handleBackToWorkers}
            onOpenQuickAddWithWorker={(id) => handleOpenQuickAdd(id)}
            onOpenEditWorker={handleOpenEditWorker}
            onShowToast={showToast}
          />
        ) : (
          <>
            {currentTab === 'dashboard' && (
              <DashboardView
                key={refreshKey}
                onSelectWorker={handleSelectWorker}
                onOpenQuickAddWithWorker={canEdit ? (id) => handleOpenQuickAdd(id) : undefined}
                onViewAllWorkers={() => setCurrentTab('workers')}
              />
            )}

            {currentTab === 'leaderboard' && (
              <LeaderboardView key={refreshKey} onSelectWorker={handleSelectWorker} />
            )}

            {currentTab === 'workers' && (
              <WorkerListView
                workers={workers}
                isLoading={isLoading}
                onSelectWorker={handleSelectWorker}
                onOpenAddWorker={handleOpenAddWorker}
                onOpenEditWorker={handleOpenEditWorker}
                onOpenQuickAddWithWorker={(id) => handleOpenQuickAdd(id)}
                onRefresh={loadWorkers}
              />
            )}
          </>
        )}
      </main>

      {/* Quick Add Payment (Paste SMS) Modal */}
      <QuickAddPaymentModal
        isOpen={isQuickAddOpen && canEdit}
        onClose={() => setIsQuickAddOpen(false)}
        workers={workers}
        preselectedWorkerId={quickAddWorkerId}
        onPaymentSuccess={handlePaymentSuccess}
        onShowToast={showToast}
      />

      {/* Add / Edit Worker Modal */}
      <AddWorkerModal
        isOpen={isAddWorkerOpen && canEdit}
        onClose={() => setIsAddWorkerOpen(false)}
        workerToEdit={workerToEdit}
        onSuccess={handleWorkerSaved}
      />

      {/* Standalone Train SMS Modal */}
      <TrainSmsModal
        isOpen={isTrainModalOpen && canEdit}
        onClose={() => setIsTrainModalOpen(false)}
        onPatternSaved={() => showToast('success', 'SMS Pattern saved and active for future SMS!')}
        onShowToast={showToast}
      />

      {/* Share records with another device */}
      <ShareModal
        isOpen={isShareOpen}
        onClose={() => {
          setIsShareOpen(false);
          setIncomingFile(null);
        }}
        onImported={handleWorkerSaved}
        incoming={incomingFile}
      />

      {/* This device: name and role */}
      <DeviceSettingsModal
        isOpen={settingsMode !== 'closed'}
        firstRun={settingsMode === 'first-run'}
        onClose={() => setSettingsMode('closed')}
        onSaved={(msg) => showToast('success', msg)}
      />

      {/* Toasts Container */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
