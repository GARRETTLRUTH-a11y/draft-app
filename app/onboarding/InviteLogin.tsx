"use client";
import { SignInChoices } from "@/components/SignInChoices";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
type Mode = "choose" | "create" | "existing";
export function InviteLogin({
  connect,
  locked,
  preview,
  signedIn,
}: {
  connect: () => void;
  locked: boolean;
  preview: boolean;
  signedIn: boolean;
}) {
  const [mode, show] = useState<Mode>("choose");
  const [busy, wait] = useState(false);
  const [message, note] = useState("");
  const [email, write] = useState("");
  const [visible, reveal] = useState(false);
  const create = mode === "create";
  function change(next: Mode) {
    show(next);
    note("");
    reveal(false);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const password = String(new FormData(form).get("password") || "");
    const credentials = { email: email.trim(), password };
    wait(true);
    note("");
    try {
      const { data, error } = create
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: location.origin + "/onboarding" },
          })
        : await supabase.auth.signInWithPassword(credentials);
      if (error) {
        if (error.code === "email_not_confirmed")
          note("Confirm your email, then sign in here with the same address.");
        else if (
          error.code === "user_already_exists" ||
          error.code === "email_exists"
        ) {
          change("existing");
          note("Try signing in with your existing account.");
        } else if (error.status === 429)
          note("Too many attempts. Try again later or use Discord.");
        else if (error.code === "weak_password") note(error.message);
        else
          note(
            create
              ? "Couldn’t create this account. If you have an account, choose Sign in. You can also use Discord."
              : "Check your email and password. If you joined with Discord, choose Discord from the sign-in options.",
          );
        return;
      }
      if (data.session) {
        location.reload();
        return;
      }
      change("existing");
      note(
        "Check your inbox and spam folder for a confirmation link. After confirming, return here and sign in. Already registered? Sign in now.",
      );
    } catch {
      note("Couldn’t reach Genesis. Check your connection and try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="ob-login">
      {locked ? (
        <>
          <p>
            This invite is locked to a Discord account. Use the invited account
            or ask the commissioner for a new private link to use email.
          </p>
          <button
            type="button"
            onClick={connect}
            disabled={busy}
            className="ob-go"
          >
            {signedIn ? "Switch Discord account" : "Continue with Discord"}
          </button>
        </>
      ) : (
        <>
          <p>
            Choose how to sign in. You’ll get the league’s Discord invite after
            you confirm your team.
          </p>
          {mode === "choose" ? (
            <SignInChoices
              email={() =>
                preview ? connect() : change(signedIn ? "existing" : "create")
              }
              discord={connect}
              busy={busy}
            />
          ) : (
            <form onSubmit={submit}>
              <button
                type="button"
                className="ob-link"
                disabled={busy}
                onClick={() => change("choose")}
              >
                ← Sign-in options
              </button>
              <div className="ob-row">
                <h2>
                  {create ? "Create a Genesis account" : "Sign in with email"}
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  className="ob-link"
                  onClick={() => change(create ? "existing" : "create")}
                >
                  {create ? "Already registered? Sign in" : "Create account"}
                </button>
              </div>
              <label>
                Email
                <input
                  type="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  value={email}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  key={mode}
                  type={visible ? "text" : "password"}
                  required
                  name="password"
                  minLength={create ? 8 : 1}
                  placeholder={create ? "At least 8 characters" : undefined}
                  autoComplete={create ? "new-password" : "current-password"}
                />
              </label>
              <button
                type="button"
                className="ob-link"
                onClick={() => reveal(!visible)}
              >
                {visible ? "Hide" : "Show"} password
              </button>
              {message && (
                <p className="ob-note" role="status">
                  {message}
                </p>
              )}
              <button disabled={busy} type="submit" className="ob-go">
                {busy
                  ? "Please wait…"
                  : create
                    ? "Create account & continue"
                    : "Sign in & continue"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
