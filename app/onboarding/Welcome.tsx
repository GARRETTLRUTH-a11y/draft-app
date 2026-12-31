"use client";
import { BrowserHelp, BrowserSteps } from "@/components/BrowserGuide";
import { attempts } from "@/lib/browserGuide";
import type { GuideView } from "@/lib/joinGuide";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase, browserSession } from "@/lib/supabaseClient";
import type { Edition } from "@/lib/handbook";
import { zones, type Profile } from "@/lib/contactFields";
import type { School } from "@/lib/onboardingTeams";
import { TeamLogo } from "@/components/School";
import {
  prestigePolicy,
  describeLimits,
  type PlayerLimits,
} from "@/lib/teamLimits";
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
      guide: GuideView;
      linked: boolean;
      method: "search" | "invite";
      team: string;
      stars: number;
      instructions: string;
    }
);
import {
  clearLogin,
  inviteKey as storageKey,
  markLogin,
  stageInvite,
  validInvite,
} from "@/lib/inviteReturn";

function finishLogin() {
  clearLogin(sessionStorage);
  document.cookie =
    "genesis_invite_login=; Path=/; Max-Age=0; Secure; SameSite=Lax";
}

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
    [accepted, check] = useState(false),
    [reviewed, review] = useState(false);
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
          <article>
            <BrowserSteps />
            <label className="ob-agree">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => review(e.target.checked)}
              />
              <span>I reviewed how to open Genesis in my browser.</span>
            </label>
          </article>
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
            disabled={!accepted || !reviewed || busy}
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
          Platform
          <select
            name="platform"
            required
            value={platform}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">Choose Platform</option>
            <option value="PS">PlayStation 5</option>
            <option>Xbox</option>
            <option>PC</option>
          </select>
        </label>
        <label>
          {platform === "PS"
            ? "PSN ID"
            : platform === "PC"
              ? "PC Username"
              : platform === "Xbox"
                ? "Xbox Gamertag"
                : "Platform Username"}
          <input
            name="tag"
            required
            maxLength={80}
            defaultValue={data.profile?.tag || ""}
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
  link,
  busy,
  reveal,
}: {
  data: Extract<State, { step: "welcome" }>;
  finishPreview?: () => void;
  busy: boolean;
  link: () => void;
  reveal?: () => Promise<string>;
}) {
  const [sampleLinked, simulate] = useState(false);
  const [secret, setSecret] = useState(""),
    [error, fail] = useState(""),
    [working, wait] = useState(false);
  const linked = d.linked || sampleLinked;
  useEffect(() => {
    if (!secret) return;
    const hide = () => setSecret("");
    const timer = setTimeout(hide, 30000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [secret]);
  async function toggle() {
    if (secret) {
      setSecret("");
      return;
    }
    wait(true);
    fail("");
    try {
      const value = finishPreview ? "Preview Only" : await reveal?.();
      if (!value)
        throw Error("The password changed. Refresh your welcome page.");
      if (!document.hidden) setSecret(value);
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Reopen your invite to refresh the instructions.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="ob-pick">
        <TeamLogo name={d.team} size={60} />
        <div>
          <h2>
            {d.team} · {d.stars} ★
          </h2>
          <p>
            Welcome, {d.profile?.name}. Your website access is active and your
            contact card is saved.
          </p>
        </div>
      </div>
      {(d.guide.description || d.instructions) && (
        <div className="ob-note">
          <b>From Your Commissioner</b>
          {d.guide.description && (
            <p className="ob-body" data-verbatim>
              {d.guide.description}
            </p>
          )}
          {d.instructions && (
            <p className="ob-body" data-verbatim>
              {d.instructions}
            </p>
          )}
        </div>
      )}
      <article>
        <small>Step 1 · Discord</small>
        <h2>{linked ? "✓ Discord Linked" : "Connect Your Discord"}</h2>
        <p>
          Use the same Discord account you used to sign in. Join the Genesis
          server to schedule games and get advance updates.
        </p>
        <div className="ob-actions">
          {d.guide.discordUrl &&
            (finishPreview ? (
              <button disabled>Join Genesis Discord</button>
            ) : (
              <a
                className="ob-link"
                href={d.guide.discordUrl}
                target="_blank"
                rel="noreferrer"
              >
                Join Genesis Discord ↗
              </a>
            ))}
          {!linked && (
            <button
              type="button"
              disabled={busy}
              className="ob-try"
              onClick={() => (finishPreview ? simulate(true) : link())}
            >
              Link Discord To Website
            </button>
          )}
        </div>
        {linked ? (
          <p role="status">
            The Genesis bot recognizes your account. After you join the server,
            the bot will check your {d.team} role automatically. Use /rta when
            you’re ready to advance.
          </p>
        ) : (
          <p>
            Link your account for your team role and bot commands. You can also
            run <code>/link</code> in Genesis Discord, then open the private
            link within 10 minutes while signed in.
          </p>
        )}
      </article>
      <article>
        <small>
          Step 2 ·{" "}
          {d.profile?.platform === "PS" ? "PlayStation 5" : d.profile?.platform}
        </small>
        <h2>Join The Online Dynasty</h2>
        <p>
          Open College Football 27 and go to Dynasty. Your team is reserved on
          the website. You still need to join in the game.
        </p>
        <div className="ob-note">
          {d.guide.leagueId && (
            <>
              <small>League ID</small>
              <p>
                <strong data-verbatim>{d.guide.leagueId}</strong>
              </p>
            </>
          )}
          <small>League Name</small>
          <p>
            <strong data-verbatim>{d.league}</strong>
          </p>
          <small>Your Team</small>
          <p>
            <strong>{d.team}</strong>
          </p>
          {d.guide.protected ? (
            <>
              <button
                type="button"
                disabled={working || busy}
                aria-expanded={!!secret}
                onClick={toggle}
              >
                {secret ? "Hide" : "Show"} League Password
              </button>
              {secret && (
                <>
                  <p>
                    <code
                      style={{
                        whiteSpace: "pre-wrap",
                        textTransform: "none",
                        overflowWrap: "anywhere",
                      }}
                      data-verbatim
                    >
                      {secret}
                    </code>
                  </p>
                  <p>
                    Keep this password private. It hides automatically after 30
                    seconds.
                  </p>
                </>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          ) : (
            <p>If prompted for a password, ask the commissioner privately.</p>
          )}
        </div>
        <ol>
          {d.method === "invite" ? (
            <li>
              Accept the commissioner’s in-game invite on your selected
              platform. Enter the league password if prompted.
            </li>
          ) : (
            <li>
              Search for the exact dynasty name above, enter the password if
              prompted and request to join. Tell the commissioner when you’ve
              submitted your request so they can approve it.
            </li>
          )}
          <li>
            Choose <strong>{d.team}</strong>. If it’s unavailable, stop and
            message the commissioner.
          </li>
          <li>
            <strong>Custom coaches only.</strong> Select Create Coach and build
            a new coach. Do not use an existing coach.
          </li>
        </ol>
      </article>
      <article>
        <small>Step 3 · Game Week</small>
        <h2>Get Ready For Your First Game</h2>
        <p>
          Confirm in Discord that you’re in. Check your matchup and advance
          deadline on the League Desk. If you face another coach, use your PvP
          thread to agree on a kickoff time and time zone.
        </p>
        <p>
          Reopen your private invitation to return to this page while you hold
          this team this season.
        </p>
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
import type { Verification } from "@/lib/inviteIdentity";

function VerifyDiscord({
  challenge,
  busy,
  error,
  run,
  connect,
}: {
  challenge: Verification;
  busy: boolean;
  error: string;
  run: (action: string, body: object) => void;
  connect: () => void;
}) {
  const [id, setId] = useState("");
  const [code, setCode] = useState("");
  function send() {
    setCode("");
    run("view", { verification: "send", discordId: id.trim() });
  }
  return (
    <section className="ob-panel">
      <small>Genesis Dynasty · Onboarding</small>
      <h1>Verify Discord</h1>
      <p>
        You're signed in, but your login didn’t include a Discord account.
        Verify it here to continue to the rules.
      </p>
      {error && (
        <p role="alert" className="ob-error">
          {error}
        </p>
      )}
      {challenge.sent && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run("view", { verification: "confirm", code: code.trim() });
          }}
        >
          <p>
            Check your Discord DMs for a six-digit code from the RTA Tool bot.
            It expires in 10 minutes.
          </p>
          <div className="ob-grid">
            <label>
              Verification code
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="ob-go" disabled={busy}>
            Verify &amp; Continue
          </button>
        </form>
      )}
      {challenge.targeted ? (
        !challenge.sent && (
          <p>The code will go to the Discord account on your invitation.</p>
        )
      ) : (
        <div className="ob-grid">
          <label>
            Discord User ID
            <input
              required
              inputMode="numeric"
              maxLength={21}
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="Numeric user ID"
            />
            <small>
              Enable Developer Mode in Discord under Settings → Advanced. Open
              your profile and choose Copy User ID.
            </small>
          </label>
        </div>
      )}
      <button
        type="button"
        disabled={busy || (!challenge.targeted && !id.trim())}
        className={challenge.sent ? "ob-link" : "ob-go"}
        onClick={send}
      >
        {challenge.sent ? "Send a new code" : "Send code via Discord DM"}
      </button>
      {busy && <p role="status">Checking Discord…</p>}
      <p>Prefer to use Discord sign-in?</p>
      <button
        type="button"
        disabled={busy}
        className="ob-link"
        onClick={connect}
      >
        Switch Discord Account
      </button>
    </section>
  );
}
export function Welcome() {
  const [challenge, setChallenge] = useState<Verification>();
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
      const result = await call<State | Verification>(
        { action, token: token.current, ...body },
        account.current,
      );
      if (seq.current !== n) return;
      if (result.step === "verify") {
        setChallenge(result);
        set(undefined);
        return;
      }
      setChallenge(undefined);
      attempts("clear");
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
        const connecting =
          hash.has("invite") &&
          new URLSearchParams(location.search).get("discord") === "1";
        if (hash.has("invite")) {
          sessionStorage.setItem(storageKey, hash.get("invite") || "");
          history.replaceState(history.state, "", location.pathname);
        }
        token.current = sessionStorage.getItem(storageKey) || "";
        if (!validInvite(token.current))
          throw Error("Open the private link from your commissioner to begin.");
        finishLogin();
        if (connecting) {
          enable(true);
          sign(true);
          await connect();
          return;
        }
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
      const destination = stageInvite(location.origin, token.current);
      if (destination) {
        location.replace(destination);
        return;
      }
      attempts("add");
      markLogin(sessionStorage);
      document.cookie =
        "genesis_invite_login=1; Path=/; Max-Age=1800; Secure; SameSite=Lax";
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "discord",
        options: {
          redirectTo: location.origin + "/onboarding",
          scopes: "identify email",
        },
      });
      if (error) throw error;
    } catch {
      try {
        finishLogin();
      } catch {}
      fail(
        "Discord sign-in could not start. Reopen your invitation in your browser.",
      );
      wait(false);
    }
  }
  if (challenge)
    return (
      <VerifyDiscord
        challenge={challenge}
        busy={busy}
        error={error}
        run={run}
        connect={connect}
      />
    );
  return (
    <PlayerSteps
      data={data}
      busy={busy}
      error={error}
      login={login}
      ready={ready}
      connect={connect}
      run={run}
      reveal={async () =>
        (
          await call<{ password: string }>(
            { action: "password", token: token.current },
            account.current,
          )
        ).password
      }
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
  reveal,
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
  reveal?: () => Promise<string>;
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
      {!data && !busy && <BrowserHelp invite />}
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
            {prestigePolicy}
            <br />
            <strong>
              Your invitation · {describeLimits(data.cap, data.limits)}
            </strong>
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
        <Finish
          key={data.guide.version}
          data={data}
          finishPreview={finishPreview}
          busy={busy}
          link={() => run("linkBot")}
          reveal={reveal}
        />
      )}
      {data && step < 3 && !finishPreview && (
        <footer>
          Invite expires {date(data.expires)} · Reopen the same link to resume.
        </footer>
      )}
    </section>
  );
}
