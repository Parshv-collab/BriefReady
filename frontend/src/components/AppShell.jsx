import { useState } from 'react';

function NavIcon({ kind }) {
  const cls = 'h-4 w-4 shrink-0';
  if (kind === 'dashboard') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z" />
      </svg>
    );
  }
  if (kind === 'intake') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
      </svg>
    );
  }
  if (kind === 'workspace') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
      </svg>
    );
  }
  return (
    <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}

export default function AppShell({
  healthStatus,
  activeView,
  onSelectDashboard,
  onSelectNew,
  onToggleHistory,
  hasActiveBrief,
  onSelectWorkspace,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);

  const statusDotClass =
    healthStatus === 'online'
      ? 'bg-emerald-500'
      : healthStatus === 'offline'
        ? 'bg-rose-500'
        : 'bg-slate-400 animate-pulse';

  const statusLabel =
    healthStatus === 'online'
      ? 'API Connected'
      : healthStatus === 'offline'
        ? 'API Offline'
        : 'Checking API';

  const navItems = [
    {
      key: 'dashboard',
      label: 'Dashboard',
      active: activeView === 'dashboard',
      onClick: () => {
        setMobileMenuOpen(false);
        onSelectDashboard();
      },
    },
    {
      key: 'intake',
      label: 'New Request',
      active: activeView === 'intake',
      onClick: () => {
        setMobileMenuOpen(false);
        onSelectNew();
      },
    },
    ...(hasActiveBrief
      ? [
          {
            key: 'workspace',
            label: 'Active Brief',
            active: activeView === 'workspace',
            onClick: () => {
              setMobileMenuOpen(false);
              onSelectWorkspace();
            },
          },
        ]
      : []),
    {
      key: 'history',
      label: 'History',
      active: false,
      onClick: () => {
        setMobileMenuOpen(false);
        onToggleHistory();
      },
    },
  ];

  const glassPillShadow =
    'border border-white/85 bg-white/65 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_12px_34px_-6px_rgba(15,23,42,0.13),0_4px_12px_-2px_rgba(15,23,42,0.06),0_0_0_1px_rgba(15,23,42,0.05),inset_0_1.5px_0_rgba(255,255,255,0.95),inset_0_-1px_0_rgba(148,163,184,0.12)]';

  const renderSidebarContent = (expanded = true) => (
    <div className="flex flex-col gap-2.5">
      {/* Floating Card 1: Brand & Primary Navigation */}
      <div
        className={`${glassPillShadow} p-1.5 space-y-1 transition-all duration-200 ${
          expanded ? 'rounded-[24px]' : 'rounded-[28px]'
        }`}
      >
        <div
          className={`flex h-9 items-center gap-2.5 ${
            expanded ? 'px-2' : 'justify-center px-0'
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold tracking-wider text-white shadow-sm">
            BR
          </div>
          {expanded && (
            <span className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
              briefready
            </span>
          )}
        </div>

        <nav aria-label="Workspace navigation" className="space-y-0.5">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              title={!expanded ? item.label : undefined}
              className={`flex h-9 w-full items-center gap-2.5 text-left text-[13px] font-medium transition-all ${
                expanded ? 'rounded-2xl px-2.5' : 'justify-center rounded-full px-0'
              } ${
                item.active
                  ? 'bg-[#e8f4fe]/90 text-sky-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                  : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
              }`}
            >
              <NavIcon kind={item.key} />
              {expanded && <span className="truncate">{item.label}</span>}
            </button>
          ))}
        </nav>
      </div>

      {/* Floating Card 2: Workspace Status */}
      <div
        className={`${glassPillShadow} p-1.5 transition-all duration-200 ${
          expanded ? 'rounded-[22px]' : 'rounded-full'
        }`}
      >
        <div
          title={!expanded ? statusLabel : undefined}
          className={`flex h-9 items-center gap-2.5 rounded-full text-xs font-medium text-slate-700 ${
            expanded ? 'px-2.5' : 'justify-center px-0'
          }`}
        >
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass}`} />
          {expanded && <span className="truncate">{statusLabel}</span>}
        </div>
      </div>

      {/* Floating Card 3: Workspace Identity */}
      <div
        className={`${glassPillShadow} p-1.5 transition-all duration-200 ${
          expanded ? 'rounded-[22px]' : 'rounded-full'
        }`}
      >
        <div
          title={!expanded ? 'Freelancer Workspace' : undefined}
          className={`flex h-9 items-center gap-2.5 rounded-full ${
            expanded ? 'px-1.5' : 'justify-center px-0'
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-800/80 text-xs font-semibold text-white shadow-sm">
            F
          </div>
          {expanded && (
            <span className="truncate text-xs font-medium text-slate-700">
              Freelancer Workspace
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Spacer for Fixed Floating Rail */}
      <div className="hidden lg:block lg:w-[84px] lg:shrink-0" aria-hidden="true" />

      {/* Desktop Hover-Expandable Floating Side Menu */}
      <aside
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => setSidebarHovered(false)}
        className={`hidden lg:fixed lg:left-5 lg:top-5 lg:z-30 lg:block transition-all duration-200 ease-out ${
          sidebarHovered ? 'w-[224px]' : 'w-[48px]'
        }`}
      >
        {renderSidebarContent(sidebarHovered)}
      </aside>

      {/* Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-[11px] font-bold text-white">
            BR
          </div>
          <span className="text-sm font-semibold text-slate-900">briefready</span>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open side menu"
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Menu
        </button>
      </header>

      {/* Mobile Slide-Over Side Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/25 backdrop-blur-sm">
          <aside className="relative h-full w-72 bg-[#fafafa] p-4 shadow-2xl overflow-y-auto">
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close side menu"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600"
              >
                Close
              </button>
            </div>
            {renderSidebarContent(true)}
          </aside>
          <div
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content */}
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:py-8 lg:pr-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
