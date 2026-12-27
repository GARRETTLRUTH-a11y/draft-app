import test from "node:test";
import assert from "node:assert/strict";
import { sendPlayRequest } from "../lib/playRequest";
import { selectDraft, type Vault, type Ballot } from "../lib/filmBallot";
import { ensureRtaCommand, nominateCommand } from "../lib/rtaCommand";
import { receiptKind } from "../lib/discordReceipt";

test("draft choices survive reload and stay private, unique and limited to five per week", () => {
  const s: Vault = { ballots: [], clips: Array.from({length:7},(_,i)=>({
    id:String(i), week:i===6?6:5, season:2029, team:"Maryland", coach:"", player:"", title:"", match:"", note:"", digest:String(i)
  })) };
  for(let i=0;i<5;i++) selectDraft(s,String(i),2029,5,true);
  assert.equal(selectDraft(s,"0",2029,5,true),true);
  assert.equal(s.ballots.length,0);
  const copy:Vault = JSON.parse(JSON.stringify(s));
  assert.throws(()=>selectDraft(copy,"5",2029,5,true));
  assert.throws(()=>selectDraft(copy,"6",2029,5,true));
  assert.equal(selectDraft(copy,"6",2029,6,true),true);
  assert.equal(selectDraft(copy,"0",2029,5,false),false);
  assert.equal(selectDraft(copy,"5",2029,5,true),true);
  copy.ballots.push({season:2029,week:5,round:0} as Ballot);
  assert.throws(()=>selectDraft(copy,"5",2029,5,false));
});

const r = { guild:"1111111111111111", thread:"2222222222222222", event:"3333333333333333",
  sender:"4444444444444444", recipient:"5555555555555555", game:"Maryland @ South Carolina · Week 5 · 2029",
  displayName:"Coach", when:"Q4 1:23", play:"Pick six @everyone" };
test("only send to a confirmed private DM, no pings or public fallback", async()=>{
  const id="6666666666666666";
  assert.equal(receiptKind({type:2,data:{name:"nominate"}}),"play nomination");
  for (const mode of ["ok","blocked","other","public"]) {
    const calls:string[]=[];
    const ok = await sendPlayRequest(r,"mock",async(url,init)=>{
      calls.push(String(url));
      const body=JSON.parse(String(init?.body));
      if(calls.length===1) {
        assert.deepEqual(body,{recipient_id:r.recipient});
        return Response.json({type:mode==="public"?0:1,id,recipients:[{id:mode==="other"?r.sender:r.recipient}]});
      }
      assert.equal(String(url),"https://discord.com/api/v10/channels/"+id+"/messages");
      assert.deepEqual(body.allowed_mentions.parse,[]);
      for (const field of [r.game,r.when,r.play,r.thread,r.sender]) assert.ok(body.content.includes(field));
      assert.equal(body.nonce,r.event);
      assert.equal(body.enforce_nonce,true);
      return Response.json({id:r.event,channel_id:id},{status:mode==="blocked"?403:200});
    });
    assert.equal(ok,mode==="ok");
    assert.equal(calls.length,mode==="public"||mode==="other"?1:2);
  }
});
test("install /nominate once without replacing other commands",async()=>{
  let n=0;
  const request:typeof fetch=async(_,init)=>{
    if(init?.method==="POST"){n++;assert.deepEqual(JSON.parse(String(init.body)),nominateCommand);}
    return Response.json(n?[nominateCommand]:[]);
  };
  for(let i=0;i<2;i++)await ensureRtaCommand(r.guild,r.sender,"mock",request,nominateCommand);
  assert.equal(n,1);
});
