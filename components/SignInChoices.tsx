"use client";
import "./sign-in-choices.css";

export function SignInChoices({
  email,
  discord,
  busy = false,
}: {
  email: () => void;
  discord: () => void;
  busy?: boolean;
}) {
  return (
    <div
      className="genesis-methods"
      role="group"
      aria-label="Choose how to sign in"
    >
      <button type="button" disabled={busy} onClick={email}>
        Email
      </button>
      <button type="button" disabled={busy} onClick={discord}>
        Discord
      </button>
    </div>
  );
}
