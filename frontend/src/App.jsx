import { useCallback, useEffect, useState } from "react";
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
  submitClarifications,
} from "./api/briefsApi.js";
import AppShell from "./components/AppShell.jsx";
import DashboardView from "./components/DashboardView.jsx";
import IntakeWorkspace from "./components/IntakeWorkspace.jsx";
import FinalRequirementsReport from "./components/FinalRequirementsReport.jsx";
import EvidenceAndFindings from "./components/EvidenceAndFindings.jsx";
import InterviewPanel from "./components/InterviewPanel.jsx";
import ClarificationsPanel from "./components/ClarificationsPanel.jsx";
import EditableBriefPanel from "./components/EditableBriefPanel.jsx";
import HistoryDrawer from "./components/HistoryDrawer.jsx";
import ClientInterviewPage from "./components/ClientInterviewPage.jsx";
import AuthPage from "./components/AuthPage.jsx";
import { onAuthChange, signOut, validateSession } from "./api/authApi.js";
import {
  getClarificationQueue,
  getInterviewResponseNotice,
  getOutcomeErrorMessage,
  resolveDisplayedInterviewUrl,
  resolveInterviewUrlFromResponse,
} from "./utils/uiHelpers.js";

function getInterviewTokenFromPath() {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/interview\/([^/]+)\/?$/);
  if (match) return decodeURIComponent(match[1]);
  // Also support the link form /?interview=<token> (static hosts only serve /).
  try {
    return new URLSearchParams(window.location.search).get("interview");
  } catch {
    return null;
  }
}

export default function App() {
  const clientInterviewToken = getInterviewTokenFromPath();
  if (clientInterviewToken) {
    // Clients open their interview link without any freelancer account.
    return <ClientInterviewPage token={clientInterviewToken} />;
  }

  return <AuthGate />;
}

/**
 * Gates the freelancer dashboard and workspace behind a verified session.
 * Hiding data in the UI is never the security boundary; the backend verifies
 * every request against the same account.
 */
function AuthGate() {
  const [authState, setAuthState] = useState({
    status: "loading",
    user: null,
    error: null,
  });

  useEffect(() => {
    let mounted = true;

    validateSession()
      .then((user) => {
        if (!mounted) return;
        setAuthState({
          status: user ? "authenticated" : "anonymous",
          user: user ?? null,
          error: null,
        });
      })
      .catch((err) => {
        if (!mounted) return;
        setAuthState({ status: "anonymous", user: null, error: err.message });
      });

    const unsubscribe = onAuthChange((session) => {
      if (!mounted || session) return;
      setAuthState((prev) =>
        prev.status === "authenticated"
          ? {
              status: "anonymous",
              user: null,
              error: "Your session has ended. Please sign in again.",
            }
          : prev,
      );
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    await signOut();
    setAuthState({ status: "anonymous", user: null, error: null });
  };

  if (authState.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="card px-6 py-5 text-center">
          <p className="text-sm font-medium text-ink">
            Loading your workspace…
          </p>
          <p className="mt-1 text-xs text-muted">Verifying your session</p>
        </div>
      </div>
    );
  }

  if (authState.status !== "authenticated") {
    return (
      <AuthPage
        initialError={authState.error}
        onAuthenticated={(user) =>
          setAuthState({
            status: "authenticated",
            user: user ?? null,
            error: null,
          })
        }
      />
    );
  }

  return (
    <FreelancerWorkspace user={authState.user} onSignOut={handleSignOut} />
  );
}

function FreelancerWorkspace({ user = null, onSignOut }) {
  const [healthStatus, setHealthStatus] = useState("checking");
  const [activeView, setActiveView] = useState("dashboard");
  const [workspaceTab, setWorkspaceTab] = useState("report");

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
  const [interviewNotice, setInterviewNotice] = useState(null);

  const [clarificationSubmitting, setClarificationSubmitting] = useState(false);
  const [clarificationError, setClarificationError] = useState(null);
  const [clarificationNotice, setClarificationNotice] = useState(null);

  // F-03: errors raised from report-tab actions must render on the report tab.
  const [reportError, setReportError] = useState(null);
  // F-10: a failed brief open must produce visible feedback.
  const [openBriefError, setOpenBriefError] = useState(null);

  const [isSavingBrief, setIsSavingBrief] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyBriefs, setHistoryBriefs] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  const clarificationQueue = getClarificationQueue(activeBrief);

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
        if (mounted) setHealthStatus("online");
      })
      .catch(() => {
        if (mounted) setHealthStatus("offline");
      });
    loadDashboard();
    return () => {
      mounted = false;
    };
  }, [loadDashboard]);

  const loadInterviewForBrief = async (briefId) => {
    setInterviewLoading(true);
    setInterviewError(null);
    setInterviewNotice(null);
    // F-04: do not restore a cached link until the session is known to be open.
    setInterviewUrl(null);
    try {
      const data = await getInterviewSession(briefId);
      setInterviewSession(data.session);
      setInterviewUrl(
        resolveDisplayedInterviewUrl({
          savedUrl: getSavedInterviewUrlForBrief(briefId),
          session: data.session,
        }),
      );
    } catch (err) {
      if (err.status === 404) {
        setInterviewSession(null);
        setInterviewUrl(null);
      } else {
        setInterviewError(err.message);
      }
    } finally {
      setInterviewLoading(false);
    }
  };

  const handleOpenBriefById = async (id, initialTab = "report") => {
    setHistoryError(null);
    setOpenBriefError(null);
    try {
      const fetched = await getBrief(id);
      setActiveBrief(fetched);
      setVersionConflict(false);
      setSaveStatus(null);
      setSaveError(null);
      setReportError(null);
      setClarificationError(null);
      setClarificationNotice(null);
      setActiveView("workspace");
      setWorkspaceTab(initialTab);
      setHistoryOpen(false);
      await loadInterviewForBrief(id);
    } catch (err) {
      setOpenBriefError(err.message);
      setHistoryError(err.message);
    }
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
    setInterviewNotice(null);
    setReportError(null);
    setOpenBriefError(null);
    setClarificationError(null);
    setClarificationNotice(null);
    try {
      const created = await analyzeRequest(payload);
      setActiveBrief(created);
      setActiveView("workspace");
      setWorkspaceTab("report");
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
    setInterviewNotice(null);
    try {
      const data = await createInterviewSession(activeBrief.id, options);
      setInterviewSession(data.session);
      // F-01: a reuse response has no interviewUrl; never erase the cached link.
      const nextUrl = resolveInterviewUrlFromResponse(data, interviewUrl);
      setInterviewUrl(nextUrl);
      if (data.interviewUrl) {
        saveInterviewUrlForBrief(activeBrief.id, data.interviewUrl);
      }
      setInterviewNotice(getInterviewResponseNotice(data));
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
    setReportError(null);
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
      // F-03: surface the failure in the report tab, where the action happened.
      setReportError(err.message);
      return false;
    } finally {
      setIsSavingBrief(false);
    }
  };

  const handleSubmitClarifications = async (answers, resetDraft) => {
    if (!activeBrief) return;
    setClarificationSubmitting(true);
    setClarificationError(null);
    setClarificationNotice(null);
    try {
      const updated = await submitClarifications(
        activeBrief.id,
        answers,
        activeBrief.version,
      );
      setActiveBrief(updated);
      setVersionConflict(false);
      resetDraft?.();
      setClarificationNotice(
        `Saved ${answers.length} answer${answers.length === 1 ? "" : "s"}. The brief, clarified facts and open questions are updated.`,
      );
      loadDashboard();
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setClarificationError(err.message);
    } finally {
      setClarificationSubmitting(false);
    }
  };

  const handleRejectSuggestion = async (rejectedKey) => {
    if (!activeBrief) return false;
    setReportError(null);
    setInterviewError(null);
    try {
      const data = await rejectInterviewSuggestion(activeBrief.id, rejectedKey);
      setInterviewSession(data.session);
      return true;
    } catch (err) {
      setReportError(err.message);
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
      setSaveStatus("saved");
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
    // F-14: handle version conflicts and unexpected failures like handleSaveBrief.
    try {
      const latest = await getBrief(briefId);
      const updated = await patchBrief(briefId, {
        expectedVersion: latest.version,
        ...outcomePayload,
      });
      if (activeBrief?.id === briefId) {
        setActiveBrief(updated);
      }
      setVersionConflict(false);
      await loadDashboard();
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      throw new Error(getOutcomeErrorMessage(err));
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
      user={user}
      onSignOut={onSignOut}
      activeView={activeView}
      hasActiveBrief={Boolean(activeBrief)}
      onSelectDashboard={() => {
        setActiveView("dashboard");
        setOpenBriefError(null);
        loadDashboard();
      }}
      onSelectNew={() => {
        setActiveView("intake");
        setOpenBriefError(null);
      }}
      onSelectWorkspace={() => setActiveView("workspace")}
      onToggleHistory={handleOpenHistory}
    >
      {versionConflict && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/30 bg-warning-soft px-5 py-3.5 text-xs text-warning"
        >
          <div>
            <p className="font-semibold">Version conflict (HTTP 409)</p>
            <p className="mt-0.5 text-warning/80">
              This brief was updated elsewhere. Reload the latest version before
              saving to avoid overwriting newer changes.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReloadActiveBrief}
            disabled={isReloading || !activeBrief}
            className="btn-secondary"
          >
            {isReloading ? "Reloading..." : "Reload Latest Brief"}
          </button>
        </div>
      )}

      {openBriefError && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/30 bg-danger-soft px-5 py-3.5 text-xs text-danger"
        >
          <p>{openBriefError}</p>
          <button
            type="button"
            onClick={() => setOpenBriefError(null)}
            className="btn-secondary"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeView === "dashboard" && (
        <DashboardView
          dashboard={dashboard}
          isLoading={dashboardLoading}
          error={dashboardError}
          onRefresh={loadDashboard}
          onNewProject={() => setActiveView("intake")}
          onOpenProject={(id) => handleOpenBriefById(id, "report")}
          onUpdateOutcome={handleUpdateDashboardOutcome}
        />
      )}

      {activeView === "intake" && (
        <div className="space-y-6">
          <IntakeWorkspace
            onAnalyze={handleAnalyze}
            isAnalyzing={isAnalyzing}
            error={analyzeError}
          />
        </div>
      )}

      {activeView === "workspace" && activeBrief && (
        <div className="space-y-6">
          {/* Workspace Sub-Navigation */}
          <div className="card flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <span className="eyebrow">
                {activeBrief.clientLabel || "Active project brief"}
              </span>
              <h2 className="mt-1 truncate font-serif text-lg text-ink">
                {activeBrief.editableBrief?.title}
              </h2>
            </div>

            <div
              className="flex flex-wrap gap-1.5"
              role="tablist"
              aria-label="Brief workspace sections"
            >
              {[
                { key: "report", label: "Final Requirements Report" },
                { key: "clarifications", label: "Clarifications" },
                { key: "interview", label: "Client Interview & Transcript" },
                { key: "evidence", label: "Source Evidence" },
                { key: "brief", label: "Editable Brief & Checklist" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setWorkspaceTab(tab.key)}
                  aria-current={workspaceTab === tab.key ? "page" : undefined}
                  className={`tab ${workspaceTab === tab.key ? "tab-active" : ""}`}
                >
                  {tab.label}
                  {tab.key === "clarifications" &&
                    clarificationQueue.openCount > 0 && (
                      <span
                        className="ml-2 rounded-full border border-warning/30 bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                        aria-label={`${clarificationQueue.openCount} open questions`}
                      >
                        {clarificationQueue.openCount}
                      </span>
                    )}
                </button>
              ))}
            </div>
          </div>

          {workspaceTab === "report" && (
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
              onOpenTranscript={() => setWorkspaceTab("interview")}
              onOpenEditor={() => setWorkspaceTab("brief")}
              onOpenClarifications={() => setWorkspaceTab("clarifications")}
              error={reportError}
            />
          )}

          {workspaceTab === "clarifications" && (
            <ClarificationsPanel
              brief={activeBrief}
              onSubmitAnswers={handleSubmitClarifications}
              isSubmitting={clarificationSubmitting}
              error={clarificationError}
              notice={clarificationNotice}
            />
          )}

          {workspaceTab === "interview" && (
            <InterviewPanel
              brief={activeBrief}
              session={interviewSession}
              interviewUrl={interviewUrl}
              isLoading={interviewLoading}
              isGenerating={interviewGenerating}
              isSavingApproval={isSavingBrief}
              error={interviewError}
              notice={interviewNotice}
              onCreateOrRegenerate={handleCreateOrRegenerateInterview}
              onRefresh={() => loadInterviewForBrief(activeBrief.id)}
              onOpenReport={() => setWorkspaceTab("report")}
            />
          )}

          {workspaceTab === "evidence" && (
            <EvidenceAndFindings
              originalRequest={activeBrief.originalRequest}
              intakeContext={activeBrief.intakeContext}
              findings={activeBrief.findings}
            />
          )}

          {workspaceTab === "brief" && (
            <EditableBriefPanel
              brief={activeBrief}
              onSaveBrief={handleSaveBrief}
              isSaving={isSavingBrief}
              saveStatus={saveStatus}
              error={saveError}
              onOpenReport={() => setWorkspaceTab("report")}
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
        onSelectBrief={(id) => handleOpenBriefById(id, "report")}
        activeBriefId={activeBrief?.id}
      />
    </AppShell>
  );
}
