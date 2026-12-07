export default function AppShell({
  healthStatus,
  activeView,
  onSelectNew,
  onToggleHistory,
  hasActiveBrief,
  onSelectWorkspace,
  children,
}) {
  const statusStyles = {
    online: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
    offline: 'border-rose-400/30 bg-rose-400/10 text-rose-200',
    checking: 'border-white/10 bg-white/5 text-slate-300',
  };

  const statusLabel =
    healthStatus === 'online'
      ? 'API Connected'
      : healthStatus === 'offline'
        ? 'API Offline'
        : 'Checking API';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070a0f]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-400/15 text-xs font-bold tracking-wider text-sky-100 shadow-[0_0_20px_rgba(56,189,248,0.2)]">
              BR
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-base font-semibold tracking-tight text-white">
                  BriefReady
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusStyles[healthStatus] || statusStyles.checking}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      healthStatus === 'online'
                        ? 'bg-emerald-400'
                        : healthStatus === 'offline'
                          ? 'bg-rose-400'
                          : 'bg-slate-400 animate-pulse'
                    }`}
                  />
                  {statusLabel}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Evidence-Grounded Requirements &amp; Brief Workspace
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSelectNew}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                activeView === 'intake'
                  ? 'glow-active'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08]'
              }`}
            >
              New Request
            </button>

            {hasActiveBrief && (
              <button
                type="button"
                onClick={onSelectWorkspace}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                  activeView === 'workspace'
                    ? 'glow-active'
                    : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08]'
                }`}
              >
                Active Brief
              </button>
            )}

            <button
              type="button"
              onClick={onToggleHistory}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              Client History
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
