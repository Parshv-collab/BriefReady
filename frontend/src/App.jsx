import { useCallback, useEffect, useState } from 'react';
import {
  analyzeRequest,
  checkHealth,
  createInterviewSession,
  getBrief,
  getDashboard,
  getInterviewSession,
  getSavedInterviewUrlForBrief,
  listBriefs,
  patchBrief,
  rejectInterviewSuggestion,
  saveInterviewUrlForBrief,
} from './api/briefsApi.js';
import AppShell from './components/AppShell.jsx';
import DashboardView from './components/DashboardView.jsx';
import IntakeWorkspace from './components/IntakeWorkspace.jsx';
import FinalRequirementsReport from './components/FinalRequirementsReport.jsx';
import EvidenceAndFindings from './components/EvidenceAndFindings.jsx';
import InterviewPanel from './components/InterviewPanel.jsx';
import EditableBriefPanel from './components/EditableBriefPanel.jsx';
import HistoryDrawer from './components/HistoryDrawer.jsx';
import ClientInterviewPage from './components/ClientInterviewPage.jsx';

function getInterviewTokenFromPath() {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/interview\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const clientInterviewToken = getInterviewTokenFromPath();
  if (clientInterviewToken) {
    return <ClientInterviewPage token={clientInterviewToken} />;
  }

  return <FreelancerWorkspace />;
}

function FreelancerWorkspace() {
  const [healthStatus, setHealthStatus] = useState('checking');
  const [activeView, setActiveView] = useState('dashboard');
  const [workspaceTab, setWorkspaceTab] = useState('report');

  const [dashboard, setDashboard] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState(null);

  const [activeBrief, setActiveBrief] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState(null);

  const [interviewSession, setInterviewSession] = useState(null);
  const [interviewUrl, setInterviewUrl] = useState(null);
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [interviewGenerating, setInterviewGenerating] = useState(false);
  const [interviewError, setInterviewError] = useState(null);

  const [isSavingBrief, setIsSavingBrief] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyBriefs, setHistoryBriefs] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const data = await getDashboard();
      setDashboard(data);
    } catch (err) {
      setDashboardError(err.message);
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    checkHealth()
      .then(() => {
        if (mounted) setHealthStatus('online');
      })
      .catch(() => {
        if (mounted) setHealthStatus('offline');
      });
    loadDashboard();
    return () => {
      mounted = false;
    };
  }, [loadDashboard]);

  const loadInterviewForBrief = async (briefId) => {
    setInterviewLoading(true);
    setInterviewError(null);
    setInterviewUrl(getSavedInterviewUrlForBrief(briefId));
    try {
      const data = await getInterviewSession(briefId);
      setInterviewSession(data.session);
    } catch (err) {
      if (err.status === 404) {
        setInterviewSession(null);
      } else {
        setInterviewError(err.message);
      }
    } finally {
      setInterviewLoading(false);
    }
  };

  const handleOpenBriefById = async (id, initialTab = 'report') => {
    setHistoryError(null);
    const fetched = await getBrief(id);
    setActiveBrief(fetched);
    setVersionConflict(false);
    setSaveStatus(null);
    setSaveError(null);
    setActiveView('workspace');
    setWorkspaceTab(initialTab);
    setHistoryOpen(false);
    await loadInterviewForBrief(id);
  };

  const handleAnalyze = async (payload) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setVersionConflict(false);
    setSaveStatus(null);
    setSaveError(null);
    setInterviewSession(null);
    setInterviewUrl(null);
    setInterviewError(null);
    try {
      const created = await analyzeRequest(payload);
      setActiveBrief(created);
      setActiveView('workspace');
      setWorkspaceTab('report');
      loadDashboard();
    } catch (err) {
      setAnalyzeError(err.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCreateOrRegenerateInterview = async (options = {}) => {
    if (!activeBrief) return;
    setInterviewGenerating(true);
    setInterviewError(null);
    try {
      const data = await createInterviewSession(activeBrief.id, options);
      setInterviewSession(data.session);
      setInterviewUrl(data.interviewUrl);
      saveInterviewUrlForBrief(activeBrief.id, data.interviewUrl);
      loadDashboard();
    } catch (err) {
      setInterviewError(err.message);
    } finally {
      setInterviewGenerating(false);
    }
  };

  const handleApproveSuggestion = async (patchPayload) => {
    if (!activeBrief) return false;
    setIsSavingBrief(true);
    setSaveError(null);
    setVersionConflict(false);
    try {
      const updated = await patchBrief(activeBrief.id, {
        expectedVersion: activeBrief.version,
        ...patchPayload,
      });
      setActiveBrief(updated);
      loadDashboard();
      return true;
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setInterviewError(err.message);
      return false;
    } finally {
      setIsSavingBrief(false);
    }
  };

  const handleRejectSuggestion = async (rejectedKey) => {
    if (!activeBrief) return false;
    setInterviewError(null);
    try {
      const data = await rejectInterviewSuggestion(activeBrief.id, rejectedKey);
      setInterviewSession(data.session);
      return true;
    } catch (err) {
      setInterviewError(err.message);
      return false;
    }
  };

  const handleSaveBrief = async (updates) => {
    if (!activeBrief) return;
    setIsSavingBrief(true);
    setSaveError(null);
    setSaveStatus(null);
    setVersionConflict(false);
    try {
      const updated = await patchBrief(activeBrief.id, updates);
      setActiveBrief(updated);
      setSaveStatus('saved');
      loadDashboard();
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setSaveError(err.message);
    } finally {
      setIsSavingBrief(false);
    }
  };

  const handleUpdateDashboardOutcome = async (briefId, outcomePayload) => {
    const latest = await getBrief(briefId);
    const updated = await patchBrief(briefId, {
      expectedVersion: latest.version,
      ...outcomePayload,
    });
    if (activeBrief?.id === briefId) {
      setActiveBrief(updated);
    }
    await loadDashboard();
  };

  const handleReloadActiveBrief = async () => {
    if (!activeBrief) return;
    setIsReloading(true);
    try {
      const latest = await getBrief(activeBrief.id);
      setActiveBrief(latest);
      setVersionConflict(false);
      setSaveError(null);
      setInterviewError(null);
      await loadInterviewForBrief(activeBrief.id);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setIsReloading(false);
    }
  };

  const handleOpenHistory = async () => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await listBriefs();
      setHistoryBriefs(data.briefs || []);
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <AppShell
      healthStatus={healthStatus}
      activeView={activeView}
      hasActiveBrief={Boolean(activeBrief)}
      onSelectDashboard={() => {
        setActiveView('dashboard');
        loadDashboard();
      }}
      onSelectNew={() => setActiveView('intake')}
      onSelectWorkspace={() => setActiveView('workspace')}
      onToggleHistory={handleOpenHistory}
    >
      {activeView === 'dashboard' && (
        <DashboardView
          dashboard={dashboard}
          isLoading={dashboardLoading}
          error={dashboardError}
          onRefresh={loadDashboard}
          onNewProject={() => setActiveView('intake')}
          onOpenProject={(id) => handleOpenBriefById(id, 'report')}
          onUpdateOutcome={handleUpdateDashboardOutcome}
        />
      )}

      {activeView === 'intake' && (
        <div className="space-y-6">
          <IntakeWorkspace
            onAnalyze={handleAnalyze}
            isAnalyzing={isAnalyzing}
            error={analyzeError}
          />
        </div>
      )}

      {activeView === 'workspace' && activeBrief && (
        <div className="space-y-6">
          {versionConflict && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-xs text-amber-900"
            >
              <div>
                <p className="font-semibold">Version Conflict (HTTP 409)</p>
                <p className="mt-0.5 text-amber-800">
                  This brief was updated elsewhere. Reload the latest version before saving to avoid overwriting newer changes.
                </p>
              </div>
              <button
                type="button"
                onClick={handleReloadActiveBrief}
                disabled={isReloading}
                className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                {isReloading ? 'Reloading...' : 'Reload Latest Brief'}
              </button>
            </div>
          )}

          {/* Workspace Sub-Navigation */}
          <div className="glass-panel flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <span className="section-label">
                {activeBrief.clientLabel || 'Active Project Brief'}
              </span>
              <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                {activeBrief.editableBrief?.title}
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { key: 'report', label: 'Final Requirements Report' },
                { key: 'interview', label: 'Client Interview & Transcript' },
                { key: 'evidence', label: 'Source Evidence' },
                { key: 'brief', label: 'Editable Brief & Checklist' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setWorkspaceTab(tab.key)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    workspaceTab === tab.key
                      ? 'glow-active'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {workspaceTab === 'report' && (
            <FinalRequirementsReport
              brief={activeBrief}
              session={interviewSession}
              isSaving={isSavingBrief}
              onMarkReviewed={() =>
                handleSaveBrief({
                  expectedVersion: activeBrief.version,
                  briefReviewedAt: new Date().toISOString(),
                })
              }
              onApproveSuggestion={handleApproveSuggestion}
              onRejectSuggestion={handleRejectSuggestion}
              onOpenTranscript={() => setWorkspaceTab('interview')}
              onOpenEditor={() => setWorkspaceTab('brief')}
            />
          )}

          {workspaceTab === 'interview' && (
            <InterviewPanel
              brief={activeBrief}
              session={interviewSession}
              interviewUrl={interviewUrl}
              isLoading={interviewLoading}
              isGenerating={interviewGenerating}
              isSavingApproval={isSavingBrief}
              error={interviewError}
              onCreateOrRegenerate={handleCreateOrRegenerateInterview}
              onRefresh={() => loadInterviewForBrief(activeBrief.id)}
              onApproveSuggestion={handleApproveSuggestion}
              onRejectSuggestion={handleRejectSuggestion}
            />
          )}

          {workspaceTab === 'evidence' && (
            <EvidenceAndFindings
              originalRequest={activeBrief.originalRequest}
              intakeContext={activeBrief.intakeContext}
              findings={activeBrief.findings}
            />
          )}

          {workspaceTab === 'brief' && (
            <EditableBriefPanel
              brief={activeBrief}
              onSaveBrief={handleSaveBrief}
              isSaving={isSavingBrief}
              saveStatus={saveStatus}
              error={saveError}
            />
          )}
        </div>
      )}

      <HistoryDrawer
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        briefs={historyBriefs}
        isLoading={historyLoading}
        error={historyError}
        onSelectBrief={(id) => handleOpenBriefById(id, 'report')}
        activeBriefId={activeBrief?.id}
      />
    </AppShell>
  );
}
