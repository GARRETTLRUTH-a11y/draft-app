"use client";
import { useEffect, useState, useRef } from "react";
import { supabase } from "@/lib/supabaseClient";
import { callbackReceipt, destination, returnKey } from "@/lib/previewLogin";
export default function Finish() {
  const [retry, setRetry] = useState("");
  const exchange = useRef<ReturnType<
    typeof supabase.auth.exchangeCodeForSession
  > | null>(null);
  useEffect(() => {
    let active = true;
    let target = "/coach";
    const finish = async () => {
      try {
        target = destination(sessionStorage.getItem(returnKey));
        const url = new URL(window.location.href);
        const code = url.searchParams.get("code");
        if (!code || url.searchParams.has("error")) throw Error();
        exchange.current ??= supabase.auth.exchangeCodeForSession(code);
        const { data, error } = await exchange.current;
        if (error || !data.session) throw Error();
        if (!active) return;
        sessionStorage.removeItem(returnKey);
        // Local UI feedback only. Never store OAuth codes or tokens here.
        try {
          sessionStorage.setItem(
            callbackReceipt,
            JSON.stringify({ user: data.session.user.id, at: Date.now() }),
          );
        } catch {
          /* A disabled storage prompt must not block the return. */
        }
        window.location.replace(target);
      } catch {
        if (active) {
          window.history.replaceState(null, "", "/login/callback");
          setRetry("/login?redirect=" + encodeURIComponent(target));
        }
      }
    };
    void finish();
    return () => {
      active = false;
    };
  }, []);
  return (
    <main>
      <section>
        <div className="p-8 text-white">
          <h1>Genesis preview</h1>
          {retry ? (
            <>
              <p role="alert">
                Discord sign-in didn’t finish. Retry in the same browser or use
                your season email and password.
              </p>
              <a className="text-cyan-300" href={retry}>
                Return to sign-in →
              </a>
            </>
          ) : (
            <p role="status">Finishing Discord sign-in…</p>
          )}
        </div>
      </section>
    </main>
  );
}
