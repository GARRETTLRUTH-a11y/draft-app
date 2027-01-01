// Only defer submissions. Discord needs the actual modal in the response
// to a command/button that opens it.
type Interaction = {
  type: number;
  data?: { name?: string; custom_id?: string };
  application_id?: string;
  token?: string;
};

export function receiptKind(interaction: Interaction) {
  const { type, data } = interaction;
  // Wager verification may need to scan the game thread before committing.
  if (type === 5 && data?.custom_id?.startsWith("genesis_pick_wager:"))
    return "pick and wager";
  if (type === 2 && ["profile","h2h","matchup","rules","report"].includes(data?.name || "")) return "private request";
  if (
    (type === 2 && data?.name === "stream") ||
    (type === 5 && data?.custom_id?.startsWith("genesis_stream_modal:"))
  ) return "stream submission";
  if (type === 5 && data?.custom_id?.startsWith("history:")) return "history submission";
  if (type === 2 && data?.name === "nominate") return "play nomination";
  if(type===3 && data?.custom_id?.startsWith("gr:"))return "PvP ruling";
  if(type===3 && data?.custom_id?.startsWith("film:"))return "film vote";
  if (
    (type === 2 && data?.name === "rta") ||
    (type === 3 && data?.custom_id?.startsWith("ready:"))
  )
    return "check-in";
  if (type === 5 && data?.custom_id?.startsWith("genesis_final_score_modal:"))
    return "final score";
}

type Kind = NonNullable<ReturnType<typeof receiptKind>>;
export function receiptTarget(interaction: Interaction, timestamp: string) {
  const app = interaction.application_id,
    token = interaction.token;
  const expected = process.env.DISCORD_APPLICATION_ID?.trim();
  if (
    !app ||
    !/^\d{16,21}$/.test(app) ||
    (expected && app !== expected) ||
    !token ||
    !/^[a-zA-Z0-9._=-]{1,512}$/.test(token) ||
    !(Math.abs(Date.now() - Number(timestamp) * 1000) < 300000)
  )
    return null;
  return (
    "https://discord.com/api/v10/webhooks/" +
    app +
    "/" +
    token +
    "/messages/@original"
  );
}

// Only retry the private message edit, never the league operation. Discord
// can briefly return 404 while it registers the initial HTTP acknowledgement.
export async function finishReceipt(
  kind: Kind,
  target: string,
  work: () => Promise<Response>,
  send = fetch,
) {
  let reply: { content: string; components?: unknown[] } = {
    content:
      "I couldn’t confirm your " +
      kind +
      ". Check Genesis before submitting again.",
  };
  try {
    const result = await work();
    const payload = await result.json();
    if (
      !result.ok ||
      payload?.type !== 4 ||
      typeof payload.data?.content !== "string" ||
      !(payload.data.flags & 64)
    )
      throw Error();
    reply = {
      content: payload.data.content,
      components: payload.data.components,
    };
  } catch {
    console.warn("Genesis could not confirm Discord " + kind);
  }
  const body = JSON.stringify({ ...reply, allowed_mentions: { parse: [] } });
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await send(target, {
      method: "PATCH",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
      headers: { "Content-Type": "application/json" },
      body,
    }).catch(() => null);
    if (response?.ok) return;
    if (
      attempt === 2 ||
      (response &&
        response.status < 500 &&
        ![404, 429, 408].includes(response.status))
    )
      break;
    const retry = Number(response?.headers.get("retry-after"));
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        Number.isFinite(retry) && retry > 0
          ? Math.min(10000, Math.ceil(retry * 1000) + 100)
          : 300 * (attempt + 1),
      ),
    );
  }
  // The webhook URL contains a private token. Never log the response or exception.
  console.warn("Genesis private Discord " + kind + " receipt unavailable");
}
