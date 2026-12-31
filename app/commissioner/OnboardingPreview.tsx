"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  prestigePolicy,
  describeLimits,
  type TeamLimits,
} from "@/lib/teamLimits";
import { call } from "../onboarding/Shared";
import { PlayerSteps, type State } from "../onboarding/Welcome";

type Props = {
  account: string;
  cap: number;
  limits: TeamLimits;
  method: string;
  instructions: string;
  close: () => void;
};

export function OnboardingPreview(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, restart] = useState(0);
  useEffect(() => {
    const node = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.showModal();
    return () => {
      node.close();
      document.body.style.overflow = previous;
    };
  }, []);
  const scrollTop = () => dialog.current?.scrollTo(0, 0);
  return createPortal(
    <dialog
      className="ob-page ob-walk"
      ref={dialog}
      aria-label="Onboarding preview"
      onCancel={props.close}
    >
      <div className="ob-rail">
        <div>
          <strong>Preview Only</strong>
          <span>Nothing will be sent, saved or reserved.</span>
        </div>
        <button
          type="button"
          onClick={() => {
            restart((n) => n + 1);
            scrollTop();
          }}
        >
          Restart
        </button>
        <button type="button" onClick={props.close}>
          Exit Preview
        </button>
      </div>
      <div className="ob">
        <header className="ob-top">
          <div aria-label="Genesis Dynasty" className="ob-mark" />
          <span>College Football 27</span>
        </header>
        <Walk key={round} {...props} scrollTop={scrollTop} />
      </div>
    </dialog>,
    document.body,
  );
}

function Walk({
  account,
  cap,
  limits,
  method,
  instructions,
  close,
  scrollTop,
}: Props & { scrollTop: () => void }) {
  const [invite, showInvite] = useState(true),
    [data, set] = useState<State>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    const marker = seq;
    return () => {
      marker.current++;
    };
  }, []);
  async function run(action: string, body: object = {}) {
    const n = ++seq.current;
    wait(true);
    fail("");
    // Only a walkthrough request can leave this component. No recipient or real invite token is used.
    const stage =
      action === "view"
        ? data?.step === "team"
          ? "profile"
          : "rules"
        : action;
    try {
      const result = await call<State>(
        {
          ...body,
          action: "walkthrough",
          cap,
          limits,
          method,
          instructions,
          stage,
          revision: data?.revision,
          accepted:
            action === "agree" ||
            data?.step === "team" ||
            data?.step === "profile",
          ...(data?.step === "team" ? { profile: data.profile } : {}),
        },
        account,
      );
      if (seq.current === n) set(result);
    } catch (e) {
      if (seq.current === n)
        fail(e instanceof Error ? e.message : "Please retry the preview.");
    } finally {
      if (seq.current === n) {
        wait(false);
        scrollTop();
      }
    }
  }
  if (invite)
    return (
      <section className="ob-panel">
        <small>Sample invitation</small>
        <h1>You’re Invited To Genesis Dynasty!</h1>
        <p>
          Review the rules, complete your contact card and choose an available
          program. {prestigePolicy} Your invitation ·{" "}
          {describeLimits(cap, limits)}. This private invite expires in 7 days.
        </p>
        <button
          className="ob-go"
          onClick={() => {
            showInvite(false);
            scrollTop();
          }}
        >
          Open Invitation →
        </button>
        <footer>
          Email and Discord sign-in are simulated. You’ll stay signed in as
          commissioner.
        </footer>
      </section>
    );
  return (
    <PlayerSteps
      data={data}
      busy={busy}
      error={error}
      login={!data}
      ready
      connect={() => run("rules")}
      run={run}
      edit={set}
      scrollTop={scrollTop}
      finishPreview={close}
    />
  );
}
