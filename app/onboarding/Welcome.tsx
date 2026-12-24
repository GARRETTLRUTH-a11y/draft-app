"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase, browserSession } from "@/lib/supabaseClient";
import type { Edition } from "@/lib/handbook";
import { zones, type Profile } from "@/lib/contactFields";
import type { School } from "@/lib/onboardingTeams";
import { TeamLogo } from "@/components/School";
import { describeLimits, type PlayerLimits } from "@/lib/teamLimits";
import { call, date, Schools } from "./Shared";
export type State = {
  revision: number;
  year: number;
  expires: number;
  cap: number;
  limits: PlayerLimits;
  handle: string;
  profile?: Profile;
} & (
  | { step: "rules"; book: Edition; changed: boolean }
  | { step: "profile" }
  | { step: "team"; schools: School[]; synced: string; version: number }
  | {
      step: "welcome";
      league: string;
      method: "search" | "invite";
      team: string;
      stars: number;
      instructions: string;
    }
);
const storageKey = "genesis-invite-v1";

function Rules({
  scrollTop,
  book,
  busy,
  agree,
}: {
  scrollTop: () => void;
  book: Edition;
  busy: boolean;
  agree: () => void;
}) {
  const [index, jump] = useState(0),
    [accepted, check] = useState(false);
  const sections = Array.from(new Set(book.articles.map((a) => a.section)));
  const move = (n: number) => {
    jump(n);
    scrollTop();
  };
  return (
    <>
      <div className="ob-row">
        <b>{sections[index]}</b>
        <small>
          Section {index + 1} / {sections.length}
        </small>
      </div>
      {book.articles
        .filter((a) => a.section === sections[index])
        .map((a, i) => (
          <article key={i}>
            <small>{a.label}</small>
            <h3>{a.title}</h3>
            <p className="ob-body">{a.body}</p>
          </article>
        ))}
      {index === sections.length - 1 ? (
        <>
          <label className="ob-agree">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => check(e.target.checked)}
            />
            <span data-verbatim>
              I have read and agree to follow all Genesis Dynasty rules,
              revision {book.revision}.
            </span>
          </label>
          <button
            className="ob-go"
            disabled={!accepted || busy}
            onClick={agree}
          >
            Accept Rules &amp; Continue →
          </button>
        </>
      ) : (
        <button className="ob-go" onClick={() => move(index + 1)}>
          Next Section →
        </button>
      )}
      {index > 0 && (
        <button className="ob-link" onClick={() => move(index - 1)}>
          ← Previous Section
        </button>
      )}
    </>
  );
}
function ContactCard({
  data,
  busy,
  save,
}: {
  data: State;
  busy: boolean;
  save: (p: object) => void;
}) {
  const [platform, set] = useState(data.profile?.platform || "");
  const zone = Object.entries(zones).find(
    ([, z]) => z === Intl.DateTimeFormat().resolvedOptions().timeZone,
  )?.[0];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <p>
        These details will appear in league Contacts once you join. Use the
        exact names other coaches need to find you.
      </p>
      <div className="ob-grid">
        <label>
          Display Name / Nickname
          <input
            name="name"
            required
            maxLength={48}
            defaultValue={data.profile?.name || ""}
            autoComplete="nickname"
          />
        </label>
        <label>
          Discord Username
          <input
            name="discord"
            required
            maxLength={80}
            defaultValue={data.profile?.discord || data.handle}
            autoCapitalize="none"
          />
        </label>
        <label>
          Console
          <select
            name="platform"
            required
            value={platform}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">Choose Console</option>
            <option value="PS">PlayStation 5</option>
            <option>Xbox</option>
          </select>
        </label>
        <label>
          {platform === "PS"
            ? "PSN ID"
            : platform
              ? "Xbox Gamertag"
              : "Gamertag / PSN ID"}
          <input
            name="tag"
            required
            maxLength={80}
            defaultValue={data.profile?.tag || ""}
            autoCapitalize="none"
          />
        </label>
        <label>
          Dynasty Screen Name / EA ID
          <input
            name="dynastyName"
            required
            maxLength={80}
            defaultValue={data.profile?.dynastyName || ""}
            autoCapitalize="none"
          />
        </label>
        <label>
          Time Zone
          <select
            name="zone"
            required
            defaultValue={data.profile?.zone || zone || ""}
          >
            <option value="">Choose Time Zone</option>
            {Object.keys(zones).map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
      </div>
      <button className="ob-go" disabled={busy}>
        Save &amp; See Eligible Teams →
      </button>
    </form>
  );
}
function Finish({
  data: d,
  finishPreview,
}: {
  data: Extract<State, { step: "welcome" }>;
  finishPreview?: () => void;
}) {
  return (
    <>
      <div className="ob-pick">
        <TeamLogo name={d.team} size={60} />
        <div>
          <h2>
            {d.team} · {d.stars} ★
          </h2>
          <p>Welcome, {d.profile?.name}. Your website access is active.</p>
        </div>
      </div>
      <article>
        <small>Console Setup</small>
        <h2>Join The Online Dynasty</h2>
        <p>
          Your school is reserved on Genesis. You still need to join in College
          Football 27.
        </p>
        {d.instructions && (
          <div className="ob-note">
            <b>From Your Commissioner</b>
            <p className="ob-body">{d.instructions}</p>
          </div>
        )}
        <ol>
          {d.method === "invite" ? (
            <>
              <li>
                Watch for the commissioner’s in-game invitation to{" "}
                <strong>{d.league}</strong>. They’ll use your EA ID{" "}
                <strong>{d.profile?.dynastyName}</strong> or console ID{" "}
                <strong>{d.profile?.tag}</strong>.
              </li>
              <li>
                Open College Football 27 on{" "}
                {d.profile?.platform === "PS" ? "PlayStation 5" : "Xbox"}, go to
                Dynasty and accept the invitation for that league.
              </li>
            </>
          ) : (
            <>
              <li>
                Open College Football 27 on{" "}
                {d.profile?.platform === "PS" ? "PlayStation 5" : "Xbox"} and go
                to Dynasty. Search for this online dynasty by its exact name.
                <div className="ob-note">
                  <strong data-verbatim>{d.league}</strong>
                </div>
              </li>
              <li>
                Request to join. Let the commissioner know you’ve submitted your
                request and wait for approval.
              </li>
            </>
          )}
          <li>
            Choose <strong>{d.team}</strong> and create your coach according to
            the rules. If the team is unavailable, stop and message the
            commissioner.
          </li>
          <li>
            Confirm in Discord that you’re in. Check your first matchup and the
            advance deadline on the League Desk.
          </li>
        </ol>
      </article>
      {finishPreview ? (
        <button className="ob-go" onClick={finishPreview}>
          Finish Preview →
        </button>
      ) : (
        <Link className="ob-go" href="/">
          Open League Desk →
        </Link>
      )}
    </>
  );
}
export function Welcome() {
  const token = useRef(""),
    account = useRef(""),
    seq = useRef(0);
  const [data, set] = useState<State>(),
    [busy, wait] = useState(true),
    [error, fail] = useState(""),
    [login, sign] = useState(false),
    [ready, enable] = useState(false);
  async function run(action: string, body: object = {}) {
    const n = ++seq.current;
    wait(true);
    fail("");
    try {
      const result = await call<State>(
        { action, token: token.current, ...body },
        account.current,
      );
      if (seq.current !== n) return;
      set(result);
      window.scrollTo(0, 0);
    } catch (e) {
      if (seq.current === n) {
        fail(e instanceof Error ? e.message : "Refresh and try again.");
        window.scrollTo(0, 0);
      }
    } finally {
      if (seq.current === n) wait(false);
    }
  }
  useEffect(() => {
    let mounted = true;
    const start = async () => {
      try {
        const hash = new URLSearchParams(location.hash.slice(1));
        if (hash.has("invite")) {
          sessionStorage.setItem(storageKey, hash.get("invite") || "");
          history.replaceState(history.state, "", location.pathname);
        }
        token.current = sessionStorage.getItem(storageKey) || "";
        if (!/^[a-f0-9]{64}$/.test(token.current))
          throw Error("Open the private link from your commissioner to begin.");
        const session = await browserSession();
        if (!mounted) return;
        enable(true);
        if (!session || session.user.is_anonymous) {
          sign(true);
          wait(false);
          return;
        }
        account.current = session.user.id;
        await run("view");
      } catch (e) {
        if (mounted) {
          fail(
            e instanceof Error
              ? e.message
              : "Enable browser storage and reopen your invite.",
          );
          wait(false);
        }
      }
    };
    void start();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, session) => {
      if (mounted && account.current && account.current !== session?.user.id) {
        seq.current++;
        set(undefined);
        location.reload();
      }
    });
    const reload = () => location.reload();
    window.addEventListener("hashchange", reload);
    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener("hashchange", reload);
    };
  }, []);
  async function connect() {
    wait(true);
    fail("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "discord",
        options: {
          redirectTo: location.origin + "/onboarding",
          scopes: "identify email",
        },
      });
      if (error) throw error;
    } catch {
      fail(
        "Discord sign-in could not start. Reopen your invitation in your browser.",
      );
      wait(false);
    }
  }
  return (
    <PlayerSteps
      data={data}
      busy={busy}
      error={error}
      login={login}
      ready={ready}
      connect={connect}
      run={run}
      edit={(value) => set(value)}
      scrollTop={() => window.scrollTo(0, 0)}
    />
  );
}

// The live signup and commissioner walkthrough supply different actions to the same screens.
export function PlayerSteps({
  data,
  busy,
  error,
  ready,
  login,
  connect,
  run,
  edit,
  scrollTop,
  finishPreview,
}: {
  data?: State;
  busy: boolean;
  error: string;
  ready: boolean;
  login: boolean;
  connect: () => void;
  run: (action: string, body?: object) => void;
  edit: (value: State) => void;
  scrollTop: () => void;
  finishPreview?: () => void;
}) {
  const step = ["rules", "profile", "team", "welcome"].indexOf(
    data?.step || "",
  );
  return (
    <section className="ob-panel">
      <small>
        Genesis Dynasty {data ? " · " + data.year : ""} / Onboarding
      </small>
      <h1>
        {[
          "Review League Rules",
          "Your Contact Card",
          "Choose Your Team",
          "You’re In",
        ][step] || "Join Genesis Dynasty"}
      </h1>
      <div className="ob-track">
        {["Rules", "Contacts", "Team", "Welcome"].map((s, n) => (
          <span
            key={s}
            data-lit={n <= step}
            aria-current={n === step ? "step" : undefined}
          >
            {n < step ? "✓ " : n + 1 + " "}
            {s}
          </span>
        ))}
      </div>
      {busy && <p role="status">Checking league details…</p>}
      {error && (
        <div className="ob-error" role="alert">
          {error}{" "}
          {ready && !login && (
            <button className="ob-link" onClick={() => run("view")}>
              Refresh
            </button>
          )}
        </div>
      )}
      {!data && ready && !busy && (
        <>
          <p>
            Use your invited Discord account. Review the rules, complete your
            contact card and pick your program to unlock the League Desk.
          </p>
          <button className="ob-go" onClick={connect}>
            {login ? "Continue With Discord" : "Switch Discord Account"}
          </button>
          <p>
            For best results, open your private link in Safari or Chrome and
            finish sign-in in the same tab.
          </p>
        </>
      )}
      {data?.step === "rules" && (
        <>
          {data.changed && (
            <p className="ob-note">
              The rules changed. Please review the latest edition.
            </p>
          )}
          <Rules
            key={data.book.revision}
            scrollTop={scrollTop}
            book={data.book}
            busy={busy}
            agree={() =>
              run("agree", { revision: data.book.revision, accepted: true })
            }
          />
        </>
      )}
      {data?.step === "profile" && (
        <ContactCard
          data={data}
          busy={busy}
          save={(profile) => run("profile", { profile })}
        />
      )}
      {data?.step === "team" && (
        <>
          <p>
            <strong>{describeLimits(data.cap, data.limits)}</strong>
            <br />
            These are potential matchups against current coaches. Games marked
            “This Week” count only if you join before kickoff. We’ll check again
            when you confirm.
          </p>
          <div className="ob-row">
            <button
              className="ob-link"
              disabled={busy}
              onClick={() => {
                edit({ ...data, step: "profile" });
                scrollTop();
              }}
            >
              ← Edit Contacts
            </button>
            <button
              className="ob-link"
              disabled={busy}
              onClick={() => run("view")}
            >
              Refresh Schools
            </button>
          </div>
          <Schools
            key={data.synced + data.version}
            schools={data.schools}
            synced={data.synced}
            busy={busy}
            onJoin={(s) =>
              run("join", {
                team: s.name,
                stars: s.stars,
                overall: s.overall,
                pvps: s.pvps,
                version: data.version,
              })
            }
          />
        </>
      )}
      {data?.step === "welcome" && (
        <Finish data={data} finishPreview={finishPreview} />
      )}
      {data && step < 3 && !finishPreview && (
        <footer>
          Invite expires {date(data.expires)} · Reopen the same link to resume.
        </footer>
      )}
    </section>
  );
}
