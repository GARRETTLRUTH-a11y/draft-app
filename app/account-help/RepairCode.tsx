"use client";
import { useEffect, useState, useRef } from "react";
import { browserSession, supabase } from "@/lib/supabaseClient";
export function RepairCode() {
  const activeUser = useRef<string | undefined>(undefined);
  const [email, show] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [note, tell] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, session) => {
      show(session?.user.email || "");
      if (activeUser.current !== session?.user.id) {
        activeUser.current = session?.user.id;
        setCode("");
        tell("");
      }
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (code) {
      const timer = setTimeout(() => {
        setCode("");
        tell("Code expired. Generate a new one.");
      }, 600000);
      return () => clearTimeout(timer);
    }
  }, [code]);
  async function generate() {
    setBusy(true);
    tell("");
    try {
      const session = await browserSession();
      if (!session || session.user.email !== email)
        throw Error("Check your sign-in and try again.");
      const res = await fetch("/api/genesis/accounts", {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "code" }),
      });
      const data = await res.json();
      if (!res.ok || !data.code) throw Error(data.error || "Try again.");
      if ((await browserSession())?.user.id === session.user.id)
        setCode(data.code);
    } catch (e) {
      tell(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  const btn =
    "inline-block rounded-lg bg-amber-300 px-5 py-3 font-bold text-black";
  return (
    <section className="mx-auto max-w-md rounded-2xl border border-white/20 bg-neutral-950 p-6 text-left text-white">
      <h1 className="mb-3 text-3xl font-bold">Recover your team</h1>
      <p>
        Already have a team? Sign in with the login you want to keep. Send a
        repair code privately to the Genesis commissioner so they can reconnect
        your team.
      </p>
      {email === null ? (
        <p>Checking sign-in…</p>
      ) : email ? (
        <>
          <p className="my-4 break-all font-bold">{email}</p>
          {code ? (
            <>
              <p>
                Valid for 10 minutes. Never share a password, sign-in code or
                private invite.
              </p>
              <input
                aria-label="Genesis repair code"
                className="my-3 w-full rounded border p-3 font-mono"
                value={code}
                onFocus={(e) => e.currentTarget.select()}
                readOnly
              />
              <button
                className={btn}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(code);
                    tell("Repair code copied.");
                  } catch {
                    tell("Select and copy the code above.");
                  }
                }}
              >
                Copy repair code
              </button>
            </>
          ) : (
            <button className={btn} disabled={busy} onClick={generate}>
              {busy ? "Checking…" : "Get repair code"}
            </button>
          )}
          <button
            className="mt-4 block text-amber-300 underline"
            onClick={async () => {
              await supabase.auth.signOut({ scope: "local" });
            }}
          >
            Switch account
          </button>
        </>
      ) : (
        <a href="/login?redirect=%2Faccount-help" className={btn + " mt-4"}>
          Sign in
        </a>
      )}
      <p role="status" className="mt-3">
        {note}
      </p>
      <a href="/" className="mt-4 inline-block text-amber-300">
        Return to Genesis
      </a>
    </section>
  );
}
