"use client";
import { SignInChoices } from "@/components/SignInChoices";
import { BrowserHelp } from "@/components/BrowserGuide";
import { attempts } from "@/lib/browserGuide";

import { destination, returnKey, callbackPath } from "@/lib/previewLogin";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { leagueReturnUrl } from "@/lib/leagueNavigation";
import { browserSession, supabase, sessionMode } from "@/lib/supabaseClient";

type Props = { preview: boolean; genesis?: boolean };
export default function LoginForm({ preview, genesis }: Props) {
  return (
    <Suspense>
      <LoginPageContent preview={preview} genesis={genesis} />
    </Suspense>
  );
}

function describeAuthError(message: string) {
  if (message.toLowerCase().includes("anonymous sign-ins")) {
    return "Enter an email and password.";
  }

  return message;
}

function LoginPageContent({ preview, genesis }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const target = searchParams.get("redirect");
  const local =
    target?.startsWith("/") &&
    !/^\/[\/\\]/.test(target) &&
    !/[\r\n\t]/.test(target)
      ? target
      : null;
  const redirectTarget = preview
    ? destination(target)
    : local || (genesis ? "/" : "/create");

  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active)
        setUserEmail(
          session?.user && !session.user.is_anonymous
            ? session.user.email || "League account"
            : null,
        );
    });
    void browserSession()
      .then((session) => {
        if (!active) return;
        // Only resume passive page navigation. Account linking, sign-out
        // and manual account switching still require explicit user action.
        if (
          genesis &&
          !preview &&
          session &&
          !session.user.is_anonymous &&
          local &&
          !/^\/(?:login|link-discord|auth|api)(?:[/?#]|$)/i.test(local) &&
          new URL(local, window.location.origin).origin ===
            window.location.origin
        ) {
          router.replace(local);
          return;
        }
        setChecking(false);
      })
      .catch(() => {
        if (active) {
          setMessage("Couldn’t reconnect. Check your connection and refresh.");
          setChecking(false);
        }
      });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [genesis, preview, local, router]);

  async function signUp() {
    if (!email.trim() || !password) {
      setMessage("Enter an email and password.");
      return;
    }

    setIsLoading(true);
    setMessage("");

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo:
          typeof window !== "undefined"
            ? leagueReturnUrl(redirectTarget, window.location.origin)
            : undefined,
      },
    });

    if (error) {
      setMessage(describeAuthError(error.message));
    } else if (data.session) {
      router.push(redirectTarget);
      return;
    } else {
      setMessage(
        "Account created. Check your email if Supabase requires confirmation.",
      );
    }

    setIsLoading(false);
  }

  async function signIn() {
    if (!email.trim() || !password) {
      setMessage("Enter an email and password.");
      return;
    }

    setIsLoading(true);
    setMessage("");

    if (genesis && !preview) attempts("add");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (!error) {
      router.push(redirectTarget);
      return;
    }

    setMessage(describeAuthError(error.message));
    setIsLoading(false);
  }

  async function signInWithDiscord() {
    setIsLoading(true);
    setMessage("");

    if (preview) {
      try {
        sessionStorage.setItem(returnKey, redirectTarget);
      } catch {
        setMessage(
          "Allow browser storage or use your season email and password.",
        );
        setIsLoading(false);
        return;
      }
    }
    const redirectTo = leagueReturnUrl(
      preview ? callbackPath : redirectTarget,
      window.location.origin,
    );

    if (genesis && !preview) attempts("add");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "discord",
      options: {
        redirectTo,
        scopes: "identify email",
      },
    });

    if (error) {
      setMessage(error.message);
      setIsLoading(false);
    }
  }

  async function signOut() {
    setIsLoading(true);
    setMessage("");

    const { error } = await supabase.auth.signOut(
      preview || genesis ? { scope: "local" } : undefined,
    );

    if (error) {
      setMessage(error.message);
    } else {
      setMessage("Signed out.");
    }

    setIsLoading(false);
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <section className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-10">
        <div className="rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl">
          <div className="mb-6">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
              {preview
                ? "Genesis Dynasty · Preview"
                : genesis
                  ? "Genesis Dynasty"
                  : "CFB Draft Tool"}
            </p>

            <h1 className="mt-4 text-4xl font-black">
              {genesis || preview ? (
                <>
                  {redirectTarget === "/coach" ? "Coach" : "League"}{" "}
                  <em>sign-in</em>
                </>
              ) : (
                "Login / Signup"
              )}
            </h1>

            <p className="mt-3 text-slate-400">
              {preview
                ? "Use the same account you used for the league. If Discord opens the old site, sign in here with your season email and password."
                : genesis
                  ? "Use your team account. If you opened this inside Discord and keep getting signed out, open Genesis directly in Safari or Chrome."
                  : "This is the first step toward saving drafts to your account."}
            </p>
          </div>

          {genesis && !checking && sessionMode !== "localStorage" && (
            <p role="status" className="text-sm text-amber-200">
              {sessionMode === "sessionStorage"
                ? "This browser can only keep you signed in within this tab."
                : "This browser blocks saved sign-ins. Reloading can sign you out."}{" "}
              For a lasting sign-in, open Genesis in Safari or Chrome with site
              storage enabled.
            </p>
          )}
          {genesis && !preview && <BrowserHelp />}
          {checking ? (
            <p role="status">Checking saved sign-in…</p>
          ) : userEmail ? (
            <div className="rounded-3xl border border-green-400/30 bg-green-400/10 p-5">
              <p className="text-sm font-semibold text-green-200">
                Signed in as
              </p>

              <p className="mt-2 text-xl font-black">{userEmail}</p>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Link
                  href={redirectTarget}
                  className="rounded-2xl bg-cyan-400 px-5 py-3 text-center font-bold text-slate-950 transition hover:bg-cyan-300"
                >
                  {genesis || preview
                    ? "Continue to Genesis"
                    : searchParams.get("redirect")
                      ? "Continue to Draft"
                      : "Go to Draft Builder"}
                </Link>

                <button
                  onClick={signOut}
                  disabled={isLoading}
                  className="rounded-2xl bg-white/10 px-5 py-3 font-bold text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : !emailMode ? (
            <SignInChoices
              email={() => {
                setMessage("");
                setEmailMode(true);
              }}
              discord={signInWithDiscord}
              busy={isLoading}
            />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!isLoading) void signIn();
              }}
            >
              <button
                type="button"
                disabled={isLoading}
                className="py-2 text-sm text-slate-300"
                onClick={() => {
                  setPassword("");
                  setMessage("");
                  setEmailMode(false);
                }}
              >
                ← Sign-in options
              </button>
              <input
                aria-label="Email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Email"
                type="email"
                className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-white outline-none placeholder:text-slate-500 focus:border-cyan-300"
              />

              <input
                aria-label="Password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password"
                type="password"
                className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-white outline-none placeholder:text-slate-500 focus:border-cyan-300"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="rounded-2xl bg-cyan-400 px-5 py-3 font-bold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Sign In
                </button>

                {!preview && (
                  <button
                    type="button"
                    onClick={signUp}
                    disabled={isLoading}
                    className="rounded-2xl bg-white px-5 py-3 font-bold text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Sign Up
                  </button>
                )}
              </div>
            </form>
          )}

          {message && (
            <div className="mt-6 rounded-2xl border border-cyan-400/30 bg-cyan-400/10 p-4 text-sm font-semibold text-cyan-100">
              {message}
            </div>
          )}

          <div className="mt-6">
            <Link
              href="/"
              className="text-sm font-bold text-cyan-300 hover:text-cyan-200"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
