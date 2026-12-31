import { test } from "node:test";
import assert from "node:assert/strict";
import { invitePolicy, syncInvites } from "../lib/discordInvites";
import { botId, server } from "../lib/discordActivity";
test("block outside invitations, exempt league links and vanity codes", () => {
  const rule = invitePolicy([{code:"Mine"}, {code:"Mine"}],"Home");
  assert.deepEqual(rule.actions, [{type:1}]);
  assert.equal(rule.trigger_metadata.allow_list.length,6);
  for (const url of ["discord.gg/Mine", "discord.com/invite/Home", "discordapp.com/invite/Mine"])
    assert.ok(rule.trigger_metadata.allow_list.includes("*"+url+"*"));
  assert.throws(()=>invitePolicy([{code:"*"}]));
  assert.throws(()=>invitePolicy([{code:"Other",guild:{id:botId}}]));
  assert.throws(()=>invitePolicy(Array.from({length:34},(_,i)=>({code:String(i)}))));
});
test("guard verifies new rule, updates league exceptions and respects manual disable", async () => {
  const old = process.env.DISCORD_APPLICATION_ID;
  process.env.DISCORD_APPLICATION_ID = botId;
  try {
    const rule = {...invitePolicy([{code:"Mine"}]),id:"123456789012345678",creator_id:botId,guild_id:server};
    let installed = false, creates=0, changes=0, code="Mine";
    const request = async (p:string,b?:object) => {
      if (p.endsWith("/invites")) return [{code}];
      if (p.endsWith("/roles")) return [{id:botId,permissions:"32"}];
      if (p.endsWith("/"+server)) return {id:server};
      if (p.endsWith("/"+rule.id)) return rule;
      if(b) {creates++; installed=true;return rule;}
      return installed?[rule]:[];
    };
    const patch = async (id:string) => {assert.equal(id,rule.id);changes++};
    assert.equal(await syncInvites(false,request,patch),"off");
    assert.equal(await syncInvites(true,request,patch),"verified");
    await syncInvites(false,request,patch);
    assert.equal(creates,1);
    assert.equal(changes,0);
    code="New";
    await syncInvites(false,request,patch);
    assert.equal(changes,1);
    rule.enabled=false;
    await assert.rejects(syncInvites(false,request,patch));
    rule.enabled=true;
    rule.creator_id="111111111111111111";
    await assert.rejects(syncInvites(false,request,patch));
    assert.equal(changes,1);
  } finally {
    if(old===undefined) delete process.env.DISCORD_APPLICATION_ID;
    else process.env.DISCORD_APPLICATION_ID=old;
  }
});
