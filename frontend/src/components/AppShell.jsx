import { useRef, useState } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus.js';

function NavIcon({ kind }) {
  const cls = 'h-4 w-4 shrink-0';
  if (kind === 'dashboard') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z"
        />
      </svg>
    );
  }
  if (kind === 'intake') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10"
        />
      </svg>
    );
  }
  if (kind === 'workspace') {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
        />
      </svg>
    );
  }
  return (
    <svg className={cls} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
      />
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
  const mobileMenuRef = useRef(null);
  const mobileCloseRef = useRef(null);

  useDialogFocus({
    isOpen: mobileMenuOpen,
    onClose: () => setMobileMenuOpen(false),
    containerRef: mobileMenuRef,
    initialFocusRef: mobileCloseRef,
  });

  const statusDotClass =
    healthStatus === 'online'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
      : healthStatus === 'offline'
        ? 'bg-rose-400'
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
      section: 'Analytics',
      active: activeView === 'dashboard',
      onClick: () => {
        setMobileMenuOpen(false);
        onSelectDashboard();
      },
    },
    {
      key: 'intake',
      label: 'New Request',
      section: 'Analytics',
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
            section: 'Engagement',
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
      section: 'Engagement',
      active: false,
      onClick: () => {
        setMobileMenuOpen(false);
        onToggleHistory();
      },
    },
  ];

  const renderSidebarContent = () => {
    const sections = ['Analytics', 'Engagement'];
    return (
      <div className="flex h-full flex-col gap-6">
        <div className="flex items-center gap-3 px-2">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-sky-500 shadow-lg shadow-violet-500/30">
            <svg
              className="h-5 w-5 text-white"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h10M4 17h13" />
              <path strokeLinecap="round" strokeLinejoin="round" d="m16 15 4 4-4 2" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold tracking-tight text-white">
              BriefReady <span className="text-violet-300">AI</span>
            </p>
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
              Requirements engine
            </p>
          </div>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-5">
          {sections.map((section) => {
            const sectionItems = navItems.filter((item) => item.section === section);
            if (sectionItems.length === 0) return null;
            return (
              <div key={section} className="space-y-1">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  {section}
                </p>
                {sectionItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    aria-current={item.active ? 'page' : undefined}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition ${
                      item.active
                        ? 'glow-active shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                    }`}
                  >
                    <NavIcon kind={item.key} />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-slate-300">{statusLabel}</p>
              <p className="text-[10px] text-slate-500">Private workspace</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl px-2 py-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-400/80 to-orange-500/80 text-xs font-semibold text-slate-950">
              F
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-200">Freelancer Workspace</p>
              <p className="text-[10px] text-slate-500">Local session</p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="relative min-h-screen">
      {/* Ambient background glow (reference direction) */}
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        <div className="absolute -left-32 -top-40 h-[36rem] w-[36rem] rounded-full bg-violet-600/10 blur-3xl" />
        <div className="absolute right-0 top-0 h-[30rem] w-[30rem] rounded-full bg-sky-500/10 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-[26rem] w-[26rem] rounded-full bg-indigo-600/10 blur-3xl" />
      </div>

      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/[0.07] bg-[#060d18]/80 px-4 py-6 backdrop-blur-2xl lg:flex">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 bg-[#060d18]/85 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-sky-500 text-[11px] font-bold text-white">
            BR
          </div>
          <span className="text-sm font-semibold text-white">
            BriefReady <span className="text-violet-300">AI</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open side menu"
          aria-expanded={mobileMenuOpen}
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
        >
          Menu
        </button>
      </header>

      {/* Mobile Slide-Over Side Menu */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            ref={mobileMenuRef}
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            className="relative h-full w-72 overflow-y-auto border-r border-white/10 bg-[#060d18] p-4 shadow-2xl outline-none"
          >
            <div className="mb-3 flex justify-end">
              <button
                ref={mobileCloseRef}
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close side menu"
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300"
              >
                Close
              </button>
            </div>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:ml-64 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
