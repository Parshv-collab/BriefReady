import { useState } from "react";
import { signIn, signUp } from "../api/authApi.js";

/**
 * Login / signup screen. Uses the shared design system; the full marketing
 * redesign is out of scope for this screen, but the identity must be clear.
 */
export default function AuthPage({ onAuthenticated, initialError = null }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSignup = mode === "signup";
  const title = isSignup ? "Create your account" : "Sign in to BriefReady";
  const submitLabel = isSignup ? "Create account" : "Sign in";

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
    setPassword("");
  };

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    setError(null);
    setInfo(null);
    setIsSubmitting(true);

    try {
      if (isSignup) {
        const result = await signUp({ email: email.trim(), password });
        if (!result?.session) {
          setInfo(
            "Account created. Check your email to confirm your address, then sign in.",
          );
          setMode("login");
          setPassword("");
          return;
        }
        onAuthenticated?.(result.user ?? null);
        return;
      }

      const result = await signIn({ email: email.trim(), password });
      setPassword("");
      onAuthenticated?.(result.user ?? null);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Brand panel */}
      <section className="hidden flex-col justify-between border-r border-line bg-surface p-10 lg:flex xl:p-14">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-brand font-serif text-sm font-semibold text-white">
            BR
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight text-ink">
              BriefReady
            </p>
            <p className="text-[10px] uppercase tracking-[0.18em] text-muted">
              Requirements
            </p>
          </div>
        </div>

        <div className="max-w-md space-y-5">
          <h1 className="font-serif text-3xl leading-tight text-ink xl:text-4xl">
            Turn a messy client request into a brief you can defend.
          </h1>
          <p className="text-sm leading-relaxed text-ink-2">
            BriefReady separates what the client actually confirmed from what
            you assume, runs a structured client interview, and produces a
            requirements report you can send with confidence.
          </p>
          <ol className="space-y-4 border-t border-line pt-6">
            {[
              {
                title: "Share the client's message",
                detail:
                  "Paste the request, with any budget, deadline or audience context you already know.",
              },
              {
                title: "Run the structured interview",
                detail:
                  "The client answers plain questions from a private link — no account, no dashboard.",
              },
              {
                title: "Sign the scope",
                detail:
                  "Review a report that separates confirmed facts from the decisions still open.",
              },
            ].map((step, index) => (
              <li key={step.title} className="flex gap-3.5">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-brand/25 bg-brand-soft font-mono text-[11px] font-semibold text-brand"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div>
                  <p className="text-sm font-medium text-ink">{step.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    {step.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-[11px] text-muted">
          Accounts are individual. Briefs, interviews, and reports are isolated
          per account.
        </p>
      </section>

      {/* Form panel */}
      <section className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-brand font-serif text-xs font-semibold text-white">
              BR
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">BriefReady</p>
              <p className="text-[10px] uppercase tracking-[0.16em] text-muted">
                Requirements
              </p>
            </div>
          </div>

          <h2 className="font-serif text-2xl text-ink">{title}</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            {isSignup
              ? "Your briefs, client interviews, and reports stay private to this account."
              : "Use the email and password for your freelancer account."}
          </p>

          {error && (
            <div role="alert" className="alert-error mt-5">
              {error}
            </div>
          )}

          {info && (
            <div role="status" className="alert-success mt-5">
              {info}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="auth-email" className="field-label">
                Email address
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@studio.com"
                className="field-input"
                disabled={isSubmitting}
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="field-label">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  required
                  minLength={isSignup ? 8 : undefined}
                  aria-describedby={isSignup ? "password-hint" : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    isSignup ? "At least 8 characters" : "Your password"
                  }
                  className="field-input pr-14"
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-2 my-auto h-7 rounded px-2 text-[11px] font-medium text-muted hover:text-ink"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {isSignup && (
                <p id="password-hint" className="mt-1 text-[11px] text-muted">
                  Use at least 8 characters. If email confirmation is enabled,
                  you will confirm before signing in.
                </p>
              )}
            </div>

            <button
              type="submit"
              className="btn-primary w-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <span
                    className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white"
                    aria-hidden="true"
                  />
                  Please wait…
                </>
              ) : (
                submitLabel
              )}
            </button>
          </form>

          <p className="mt-6 border-t border-line pt-5 text-xs text-ink-2">
            {isSignup ? "Already have an account?" : "New to BriefReady?"}{" "}
            <button
              type="button"
              onClick={() => switchMode(isSignup ? "login" : "signup")}
              className="link-underline font-medium"
            >
              {isSignup ? "Sign in" : "Create an account"}
            </button>
          </p>

          <p className="mt-4 text-[11px] leading-relaxed text-muted">
            Client interview links open without an account. Only freelancers
            sign in here.
          </p>
        </div>
      </section>
    </div>
  );
}
