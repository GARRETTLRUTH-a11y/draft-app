export const rtaCommand = {
  type: 1,
  name: "rta",
  description:
    "Mark your linked team ready to advance for the current Genesis week",
};

// Use a single guild command. Bulk registration would remove unrelated commands.
export async function ensureRtaCommand(
  guild: string,
  app: string,
  token: string,
  request = fetch,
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
      ...(post ? { body: JSON.stringify(rtaCommand) } : {}),
    });
    if (!r.ok) throw Error("Command registration unavailable");
    return r.json();
  };
  async function registered() {
    const list = await call();
    return list.some(
      (c: { name: string; type: number }) => c.name === "rta" && c.type === 1,
    );
  }
  if (await registered()) return;
  await call(true);
  if (!(await registered())) throw Error("Could not verify /rta");
}
