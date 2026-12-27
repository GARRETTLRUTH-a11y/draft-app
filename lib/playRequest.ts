type RequestInfo = {
  guild: string; thread: string; event: string; recipient: string; sender: string;
  displayName: string; game: string; when: string; play: string;
};

export async function sendPlayRequest(r: RequestInfo, token: string, request = fetch) {
  const id = (v: string) => /^[1-9]\d{15,20}$/.test(v);
  if (!token || ![r.guild, r.thread, r.event, r.recipient, r.sender].every(id) ||
      !r.when.trim() || !r.play.trim() || r.when.length > 80 || r.play.length > 700) return false;
  const plain = (s: string) => s.replace(/\s+/g, " ").replace(/[<>*`|~]/g, "").trim();
  const content = [
    "⭐ **Play of the Week request**",
    plain(r.game).slice(0, 180),
    "From " + plain(r.displayName).slice(0, 60) + " (<@" + r.sender + ">)",
    "**When**  " + plain(r.when),
    "**Play**  " + plain(r.play),
    "https://discord.com/channels/" + r.guild + "/" + r.thread,
  ].join("\n");
  async function post(path: string, body: object) {
    const res = await request("https://discord.com/api/v10/" + path, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(7000),
      headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error("DM unavailable");
    return res.json();
  }
  try {
    const dm = await post("users/@me/channels", { recipient_id: r.recipient });
    if (dm.type !== 1 || !id(dm.id) || dm.id === r.thread ||
        (dm.recipients && (dm.recipients.length !== 1 || dm.recipients[0].id !== r.recipient))) return false;
    const sent = await post("channels/" + dm.id + "/messages", {
      content, allowed_mentions: { parse: [] }, flags: 4, nonce: r.event, enforce_nonce: true,
    });
    return id(sent.id) && sent.channel_id === dm.id;
  } catch { return false; }
}
