import { isGenesisPreview } from "./previewScope";

const app = "1584391599729934378",
  guild = "1584385921405554800";
const commands = [
  ["ping", "Check the private Genesis test connection"],
  ["status", "Check your team's readiness and advance window"],
  ["rta", "Open ready-to-advance controls"],
  ["extension", "Request more time for this week"],
  ["kickoff", "Schedule a confirmed game for your team"],
  ["lines", "View play-credit markets for an open game"],
].map(([name, description]) => ({
  name,
  description,
  type: 1,
  options:
    name === "lines"
      ? [
          {
            type: 3,
            name: "team",
            description: "School in the matchup",
            required: false,
          },
        ]
      : [],
}));

// Only this dedicated app and guild. Never bulk-replace or remove commands.
export async function registerTestCommands(request = fetch) {
  const env = process.env;
  if (
    !isGenesisPreview() ||
    env.GENESIS_TEST_DISCORD_APPLICATION_ID !== app ||
    env.GENESIS_TEST_DISCORD_GUILD_ID !== guild ||
    env.DISCORD_APPLICATION_ID?.trim() === app
  )
    return "disabled";
  const token = env.GENESIS_TEST_DISCORD_BOT_TOKEN?.trim();
  if (!token) return "waiting for test token";
  if (
    token === env.DISCORD_BOT_TOKEN?.trim() ||
    !env.GENESIS_TEST_DISCORD_PUBLIC_KEY ||
    env.GENESIS_TEST_DISCORD_PUBLIC_KEY === env.DISCORD_PUBLIC_KEY
  )
    return "check test credentials";
  let budget = 25000;
  async function send(
    path: string,
    body?: object,
    attempt = 0,
  ): Promise<Response> {
    const response = await request("https://discord.com/api/v10" + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: "Bot " + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 429) {
      const detail = await response.json().catch(() => null);
      const seconds = Number(
        response.headers.get("retry-after") ?? detail?.retry_after ?? 5,
      );
      const delay = Math.ceil(seconds * 1000) + 300;
      if (
        attempt >= 2 ||
        !Number.isFinite(delay) ||
        delay < 300 ||
        delay > budget
      ) {
        console.log(
          "Genesis Discord rate limit",
          path === "/users/@me" ? "identity" : body ? "create" : "list",
          Number.isFinite(seconds) ? seconds : "unknown",
        );
        throw Error("Discord HTTP 429");
      }
      budget -= delay;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return send(path, body, attempt + 1);
    }
    if (!response.ok) throw Error("Discord HTTP " + response.status);
    return response;
  }
  async function api(path: string, body?: object) {
    return (await send(path, body)).json();
  }
  const me = await api("/users/@me");
  if (me.id !== app || !me.bot) return "wrong test bot";
  const path = "/applications/" + app + "/guilds/" + guild + "/commands";
  const current = await api(path);
  if (!Array.isArray(current)) return "cannot read test commands";
  for (const c of commands) {
    const old = current.find((x) => x.type === 1 && x.name === c.name);
    if (old) {
      if (
        old.description !== c.description ||
        (old.options?.length ?? 0) !== c.options.length ||
        c.options.some(
          (o, i) =>
            old.options[i].name !== o.name ||
            old.options[i].type !== o.type ||
            !!old.options[i].required !== o.required,
        )
      )
        return "existing command needs review: " + c.name;
      continue;
    }
    const created = await api(path, c);
    if (
      created.application_id !== app ||
      created.guild_id !== guild ||
      created.name !== c.name
    )
      return "check registration";
  }
  const saved = await api(path);
  return commands.every((c) =>
    saved.some(
      (s: { name: string; type: number }) => s.name === c.name && s.type === 1,
    ),
  )
    ? "6 guild commands verified"
    : "registration incomplete";
}
