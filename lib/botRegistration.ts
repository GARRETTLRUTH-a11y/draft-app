import { server, botId } from "./discordActivity";
const coach = {
  name: "coach",
  description: "Linked coach (defaults to you)",
  type: 6,
  required: false,
};
export const commands = [
  {
    name: "profile",
    description: "See a coach’s Genesis record and recent games",
    options: [coach],
  },
  {
    name: "h2h",
    description: "Your archived head-to-head record against another coach",
    options: [
      {
        name: "opponent",
        description: "Linked opponent",
        type: 6,
        required: true,
      },
    ],
  },
  {
    name: "matchup",
    description: "See this week’s opponent, line and kickoff",
    options: [coach],
  },
  {
    name: "rules",
    description: "Search the current Genesis rulebook",
    options: [
      {
        name: "search",
        description: "Keyword or phrase",
        type: 3,
        required: true,
        max_length: 80,
      },
    ],
  },
  {
    name: "report",
    description: "Privately contact the commissioner or view your own tickets",
    options: [
      {
        name: "message",
        description:
          "New private report or reply. Leave empty to see your tickets.",
        type: 3,
        max_length: 700,
      },
      {
        name: "ticket",
        description: "Ticket number for a reply or status check",
        type: 3,
        max_length: 21,
      },
    ],
  },
];
export async function registerDesk(guild: string, request = fetch) {
  if (
    guild !== server ||
    process.env.DISCORD_APPLICATION_ID?.trim() !== botId ||
    !process.env.DISCORD_BOT_TOKEN
  )
    throw Error("Incorrect league");
  const endpoint =
    "https://discord.com/api/v10/applications/" +
    botId +
    "/guilds/" +
    guild +
    "/commands";
  async function call(body?: object) {
    const r = await request(endpoint, {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw Error("Command sync failed " + r.status);
    return r.json();
  }
  type Registered = {
    type: number;
    name: string;
    description: string;
    options?: {
      type: number;
      name: string;
      required?: boolean;
      max_length?: number;
    }[];
  };
  const matches = (all: Registered[], c: (typeof commands)[number]) =>
    all.some(
      (v) =>
        v.type === 1 &&
        v.name === c.name &&
        v.description === c.description &&
        v.options?.length === c.options.length &&
        c.options.every((x, i) => {
          const opt = v.options?.[i];
          return (
            opt?.name === x.name &&
            opt.type === x.type &&
            !!opt.required === !!("required" in x && x.required) &&
            opt.max_length === ("max_length" in x ? x.max_length : undefined)
          );
        })
    );
  const before = await call();
  for (const c of commands)
    if (!matches(before, c)) await call({ type: 1, ...c });
  const after = await call();
  if (!commands.every((c) => matches(after, c)))
    throw Error("Discord command verification failed");
  console.log("Genesis Bot verified /profile /h2h /matchup /rules /report");
}
