import { useEffect, useState } from 'react';
import {
  analyzeRequest,
  checkHealth,
  getBrief,
  listBriefs,
  patchBrief,
  submitClarifications,
} from './api/briefsApi.js';
import AppShell from './components/AppShell.jsx';
import IntakeWorkspace from './components/IntakeWorkspace.jsx';
import EvidenceAndFindings from './components/EvidenceAndFindings.jsx';
import ClarificationsPanel from './components/ClarificationsPanel.jsx';
import EditableBriefPanel from './components/EditableBriefPanel.jsx';
import HistoryDrawer from './components/HistoryDrawer.jsx';

export default function App() {
  const [healthStatus, setHealthStatus] = useState('checking');
  const [activeView, setActiveView] = useState('intake');
  const [workspaceTab, setWorkspaceTab] = useState('evidence');

  const [activeBrief, setActiveBrief] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState(null);

  const [isSubmittingClarifications, setIsSubmittingClarifications] = useState(false);
  const [clarificationsError, setClarificationsError] = useState(null);

  const [isSavingBrief, setIsSavingBrief] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyBriefs, setHistoryBriefs] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  useEffect(() => {
    let mounted = true;
    checkHealth()
      .then(() => {
        if (mounted) setHealthStatus('online');
      })
      .catch(() => {
        if (mounted) setHealthStatus('offline');
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleAnalyze = async (payload) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setVersionConflict(false);
    setSaveStatus(null);
    setSaveError(null);
    setClarificationsError(null);
    try {
      const created = await analyzeRequest(payload);
      setActiveBrief(created);
      setActiveView('workspace');
      setWorkspaceTab('evidence');
    } catch (err) {
      setAnalyzeError(err.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmitClarifications = async (answers, onSuccessReset) => {
    if (!activeBrief) return;
    setIsSubmittingClarifications(true);
    setClarificationsError(null);
    setVersionConflict(false);
    try {
      const updated = await submitClarifications(
        activeBrief.id,
        answers,
        activeBrief.version
      );
      setActiveBrief(updated);
      onSuccessReset?.();
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setClarificationsError(err.message);
    } finally {
      setIsSubmittingClarifications(false);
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
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setSaveError(err.message);
    } finally {
      setIsSavingBrief(false);
    }
  };

  const handleReloadActiveBrief = async () => {
    if (!activeBrief) return;
    setIsReloading(true);
    try {
      const latest = await getBrief(activeBrief.id);
      setActiveBrief(latest);
      setVersionConflict(false);
      setSaveError(null);
      setClarificationsError(null);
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

  const handleSelectHistoryBrief = async (id) => {
    setHistoryError(null);
    try {
      const fetched = await getBrief(id);
      setActiveBrief(fetched);
      setVersionConflict(false);
      setSaveStatus(null);
      setSaveError(null);
      setClarificationsError(null);
      setActiveView('workspace');
      setWorkspaceTab('evidence');
      setHistoryOpen(false);
    } catch (err) {
      setHistoryError(err.message);
    }
  };

  return (
    <AppShell
      healthStatus={healthStatus}
      activeView={activeView}
      hasActiveBrief={Boolean(activeBrief)}
      onSelectNew={() => setActiveView('intake')}
      onSelectWorkspace={() => setActiveView('workspace')}
      onToggleHistory={handleOpenHistory}
    >
      {activeView === 'intake' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="section-label">BriefReady Workspace</span>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">
                Turn Raw Client Requests into Grounded Briefs
              </h2>
            </div>
          </div>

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
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-5 py-3.5 text-xs text-amber-100 backdrop-blur-xl"
            >
              <div>
                <p className="font-semibold">Version Conflict (HTTP 409)</p>
                <p className="mt-0.5 text-amber-200/90">
                  This brief was updated elsewhere. Reload the latest version before saving to avoid overwriting newer changes.
                </p>
              </div>
              <button
                type="button"
                onClick={handleReloadActiveBrief}
                disabled={isReloading}
                className="rounded-xl border border-amber-300/40 bg-amber-400/15 px-3.5 py-2 text-xs font-medium text-amber-100 hover:bg-amber-400/25 disabled:opacity-50"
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
              <h2 className="mt-0.5 text-lg font-semibold text-white">
                {activeBrief.editableBrief?.title}
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { key: 'evidence', label: 'Evidence & Findings' },
                { key: 'clarifications', label: 'Clarifications' },
                { key: 'brief', label: 'Editable Brief & Checklist' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setWorkspaceTab(tab.key)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    workspaceTab === tab.key
                      ? 'glow-active'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {workspaceTab === 'evidence' && (
            <EvidenceAndFindings
              originalRequest={activeBrief.originalRequest}
              intakeContext={activeBrief.intakeContext}
              findings={activeBrief.findings}
            />
          )}

          {workspaceTab === 'clarifications' && (
            <ClarificationsPanel
              clarificationQuestions={activeBrief.clarificationQuestions}
              followUpQuestions={activeBrief.followUpQuestions}
              clarificationAnswers={activeBrief.clarificationAnswers}
              clarifiedFacts={activeBrief.clarifiedFacts}
              onSubmitAnswers={handleSubmitClarifications}
              isSubmitting={isSubmittingClarifications}
              error={clarificationsError}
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
        onSelectBrief={handleSelectHistoryBrief}
        activeBriefId={activeBrief?.id}
      />
    </AppShell>
  );
}
