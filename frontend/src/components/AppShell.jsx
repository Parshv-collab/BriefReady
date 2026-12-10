import { useRef, useState } from "react";
import { useDialogFocus } from "../hooks/useDialogFocus.js";

function NavIcon({ kind }) {
  const cls = "h-4 w-4 shrink-0";
  if (kind === "dashboard") {
    return (
      <svg
        className={cls}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.6}
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z"
        />
      </svg>
    );
  }
  if (kind === "intake") {
    return (
      <svg
        className={cls}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.6}
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10"
        />
      </svg>
    );
  }
  if (kind === "workspace") {
    return (
      <svg
        className={cls}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.6}
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
        />
      </svg>
    );
  }
  return (
    <svg
      className={cls}
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.6}
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
      />
    </svg>
  );
}

function BrandMark({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex items-center justify-center rounded-md bg-brand font-serif font-semibold text-white ${
          compact ? "h-8 w-8 text-[11px]" : "h-9 w-9 text-xs"
        }`}
        aria-hidden="true"
      >
        BR
      </div>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold tracking-tight text-ink">
          BriefReady
        </p>
        {!compact && (
          <p className="text-[10px] uppercase tracking-[0.16em] text-muted">
            Requirements
          </p>
        )}
      </div>
    </div>
  );
}

export default function AppShell({
  healthStatus,
  user = null,
  onSignOut,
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
    healthStatus === "online"
      ? "bg-success"
      : healthStatus === "offline"
        ? "bg-danger"
        : "bg-muted animate-pulse";

  const statusLabel =
    healthStatus === "online"
      ? "API connected"
      : healthStatus === "offline"
        ? "API offline"
        : "Checking API";

  const navItems = [
    {
      key: "dashboard",
      label: "Dashboard",
      section: "Workspace",
      active: activeView === "dashboard",
      onClick: () => {
        setMobileMenuOpen(false);
        onSelectDashboard();
      },
    },
    {
      key: "intake",
      label: "New request",
      section: "Workspace",
      active: activeView === "intake",
      onClick: () => {
        setMobileMenuOpen(false);
        onSelectNew();
      },
    },
    ...(hasActiveBrief
      ? [
          {
            key: "workspace",
            label: "Active brief",
            section: "Engagement",
            active: activeView === "workspace",
            onClick: () => {
              setMobileMenuOpen(false);
              onSelectWorkspace();
            },
          },
        ]
      : []),
    {
      key: "history",
      label: "History",
      section: "Engagement",
      active: false,
      onClick: () => {
        setMobileMenuOpen(false);
        onToggleHistory();
      },
    },
  ];

  const renderSidebarContent = () => {
    const sections = ["Workspace", "Engagement"];
    return (
      <div className="flex min-h-full flex-col gap-6">
        <div className="px-1">
          <BrandMark />
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-6">
          {sections.map((section) => {
            const sectionItems = navItems.filter(
              (item) => item.section === section,
            );
            if (sectionItems.length === 0) return null;
            return (
              <div key={section} className="space-y-1">
                <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {section}
                </p>
                {sectionItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    aria-current={item.active ? "page" : undefined}
                    className={`nav-item ${item.active ? "nav-item-active" : ""}`}
                  >
                    <NavIcon kind={item.key} />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex items-center gap-2 px-2">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
              aria-hidden="true"
            />
            <p className="truncate text-[11px] text-muted">{statusLabel}</p>
          </div>

          <div className="flex items-center gap-2.5 rounded-md border border-line bg-surface-muted px-2.5 py-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">
              {(user?.email?.[0] ?? "F").toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink">
                {user?.email ?? "Freelancer account"}
              </p>
              <p className="text-[10px] text-muted">Private workspace</p>
            </div>
          </div>

          {typeof onSignOut === "function" && (
            <button
              type="button"
              onClick={onSignOut}
              className="btn-secondary w-full justify-start"
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-paper">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
        {renderSidebarContent()}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <BrandMark compact />
        <div className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`}
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open side menu"
            aria-expanded={mobileMenuOpen}
            className="btn-secondary"
          >
            Menu
          </button>
        </div>
      </header>

      {/* Mobile slide-over menu */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-ink/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            ref={mobileMenuRef}
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            className="flex h-full w-72 flex-col overflow-hidden border-r border-line bg-surface p-4 outline-none"
          >
            <div className="mb-3 flex shrink-0 justify-end">
              <button
                ref={mobileCloseRef}
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close side menu"
                className="btn-secondary"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {renderSidebarContent()}
            </div>
          </aside>
        </div>
      )}

      <main className="min-w-0 px-4 py-6 sm:px-6 lg:ml-64 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
