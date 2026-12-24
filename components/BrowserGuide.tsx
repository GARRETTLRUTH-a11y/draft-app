"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  browserChoice,
  discordSetting,
  attempts,
  embeddedBrowser,
} from "@/lib/browserGuide";
import { leagueOrigin } from "@/lib/leagueShare";
import "./browserGuide.css";

export function BrowserSteps() {
  return (
    <div className="gb-steps">
      <p>
        <strong>Open Links Outside Discord</strong>
      </p>
      <p>{discordSetting}</p>
      <p>{browserChoice} This applies to all Discord links on this device.</p>
    </div>
  );
}
export function HomeScreenSteps() {
  return (
    <div className="gb-steps">
      <p>Start on the Genesis homepage in your regular browser.</p>
      <p>
        <strong>iPhone · Safari</strong> — Tap Share (under the page menu on
        some versions), then Add to Home Screen. Turn on Open as Web App if
        shown and tap Add.
      </p>
      <p>
        <strong>Android · Chrome</strong> — Tap ⋮ → Add to Home screen, choose
        Install or Create shortcut, then confirm.
      </p>
      <p>Open the new icon and sign in there if prompted.</p>
    </div>
  );
}
function CopyHome() {
  const [result, set] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(leagueOrigin + "/");
      set("copied");
    } catch {
      set("manual");
    }
  }
  return (
    <div>
      <button className="gb-copy" type="button" onClick={copy}>
        Copy Genesis Link
      </button>
      <span role="status">
        {result === "copied"
          ? " Copied. Paste in Safari or Chrome."
          : result === "manual"
            ? " Press and hold to copy the address below."
            : ""}
      </span>
      {result === "manual" && (
        <input
          aria-label="Genesis address"
          readOnly
          value={leagueOrigin + "/"}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}
export function BrowserHelp({
  invite = false,
  expanded = false,
  copyAbove = false,
}: {
  invite?: boolean;
  expanded?: boolean;
  copyAbove?: boolean;
}) {
  return (
    <details className="gb-help" open={expanded || undefined}>
      <summary>Browser &amp; Sign-In Help</summary>
      <div className="gb-steps">
        <p>
          In Discord, tap the compass or the ⋯ menu and choose Open in Browser.
          You can also paste the league link into Safari or Chrome.
        </p>
        {invite && (
          <p>
            <strong>Joining the league?</strong> Open your original private
            invitation in that browser instead. Finish sign-in in the same tab.
            The homepage link below does not include your invite.
          </p>
        )}
        {!copyAbove && <CopyHome />}
        <BrowserSteps />
        <p>
          <strong>Still Getting Signed Out?</strong> Use a regular tab with site
          storage enabled. Sign in with your linked Discord account and return
          to that same browser. If it happens again, tell the commissioner your
          device, browser and which button you tapped.
        </p>
        <details>
          <summary>Add Genesis to Your Home Screen</summary>
          <HomeScreenSteps />
        </details>
      </div>
    </details>
  );
}
export function BrowserNotice() {
  const path = usePathname();
  const [mode, set] = useState<"embedded" | "repeat" | null>(null);
  useEffect(() => {
    function check() {
      const repeat = attempts() >= 2;
      const embedded = embeddedBrowser(
        navigator.userAgent,
        window.matchMedia?.("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone,
      );
      let hidden = false;
      try {
        hidden = sessionStorage.getItem("genesis:browser-dismissed") === "1";
      } catch {}
      set(repeat ? "repeat" : embedded && !hidden ? "embedded" : null);
    }
    check();
    window.addEventListener("genesis:login-attempt", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.removeEventListener("genesis:login-attempt", check);
      window.removeEventListener("pageshow", check);
    };
  }, [path]);
  if (!mode) return null;
  return (
    <aside className="gb-banner" aria-label="Genesis browser help">
      <div>
        <button
          type="button"
          className="gb-close"
          aria-label="Dismiss browser help"
          onClick={() => {
            try {
              sessionStorage.setItem("genesis:browser-dismissed", "1");
            } catch {}
            if (mode === "repeat") attempts("clear");
            set(null);
          }}
        >
          ×
        </button>
        <strong>
          {mode === "repeat"
            ? "Having Trouble Staying Signed In?"
            : "Opening Genesis in an App?"}
        </strong>
        <p>
          {path === "/onboarding"
            ? "Open your original private invite in Safari or Chrome and stay in that tab."
            : "For a more reliable sign-in, open Genesis in Safari or Chrome."}
        </p>
        {path !== "/onboarding" && <CopyHome />}
        <BrowserHelp
          copyAbove={path !== "/onboarding"}
          key={mode}
          invite={path === "/onboarding"}
          expanded={mode === "repeat"}
        />
      </div>
    </aside>
  );
}
