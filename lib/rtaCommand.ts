export const rtaCommand = {
  type: 1,
  name: "rta",
  description:
    "Mark your linked team ready to advance for the current Genesis week",
};

export const nominateCommand = {
  type: 1,
  name: "nominate",
  description: "Privately suggest a Play of the Week to the Genesis commissioner from this game thread",
  options: [
    { type: 3, name: "when", description: "Quarter and game clock or video timestamp (e.g. Q4 1:23)", required: true, max_length: 80 },
    { type: 3, name: "play", description: "Who made the play and what happened?", required: true, max_length: 700 },
  ],
};

// Use a single guild command. Bulk registration would remove unrelated commands.
export async function ensureRtaCommand(
  guild: string,
  app: string,
  token: string,
  request = fetch,
  command: typeof rtaCommand | typeof nominateCommand = rtaCommand,
) {
  if (
    ![guild, app].every((id) => /^[1-9]\d{15,20}$/.test(id)) ||
    guild === "1584385921405554800" ||
    app === "1584391599729934378" ||
    !token
  )
    throw Error("Invalid Genesis bot");
  const url =
    "https://discord.com/api/v10/applications/" +
    app +
    "/guilds/" +
    guild +
    "/commands";
  const call = async (post = false) => {
    const r = await request(url, {
      method: post ? "POST" : "GET",
      headers: {
        Authorization: "Bot " + token,
        "Content-Type": "application/json",
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
      ...(post ? { body: JSON.stringify(command) } : {}),
    });
    if (!r.ok) throw Error("Command registration unavailable");
    return r.json();
  };
  async function registered() {
    const list = await call();
    return list.some(
      (c: { name: string; type: number }) => c.name === command.name && c.type === command.type,
    );
  }
  if (await registered()) return;
  await call(true);
  if (!(await registered())) throw Error("Could not verify /" + command.name);
}
