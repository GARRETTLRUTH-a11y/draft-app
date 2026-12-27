"use client";
import { useEffect, useState } from "react";
import { browserSession, supabase } from "@/lib/supabaseClient";

type Metadata = {
  title:string; player:string; match:string; team:string; note:string;
  season:number; week:number; digest:string;
};
type ClipRequest = Metadata & { bytes:string; draft?:boolean };
type QuickHost = Window & { genesisPrivateDraft?: (input:Metadata)=>Promise<string>; genesisPrivateCheck?: (input:Metadata)=>Promise<string>; genesisPrivateUpload?: (request:ClipRequest) => Promise<string> };

async function request(body?:Record<string,unknown>) {
  const session=await browserSession();
  if (!session || session.user.is_anonymous) throw Error("Sign in to your Genesis commissioner account.");
  const response=await fetch("/api/genesis/film?manage=1",{
    method: body ? "POST" : "GET",
    headers:{authorization:"Bearer "+session.access_token,"content-type":"application/json"},
    cache:"no-store", body:body ? JSON.stringify(body) : undefined,
  });
  const data=await response.json();
  if (!response.ok) throw Error(data.error || "Could not verify the private vault.");
  return data;
}

// Only accept the nomination fields. There is no operation or channel parameter from the Mac.
async function upload(input:ClipRequest) {
  const {title,player,team,match,note,season,week,digest}=input;
  const details:Metadata={title,player,team,match,note,season,week,digest};
  const verify=()=>request({...details,op:"quickCheck"});
  const receipt=await verify();
  if(receipt.verified) return receipt;
  const raw=atob(input.bytes);
  if (!raw.length || raw.length>9500000) throw Error("Trim this nomination to fit the upload limit.");
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const sum=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
    c=>c.toString(16).padStart(2,"0")).join("");
  if(sum!==digest)throw Error("Clip transfer interrupted. Try again.");
  const ticket=await request({op:"ticket"});
  const result=await supabase.storage.from("genesis-film-vault").uploadToSignedUrl(
    ticket.path,ticket.token,new Blob([bytes],{type:"video/mp4"}),{contentType:"video/mp4",upsert:false});
  if(result.error)throw Error("Private upload failed. Keep the recording and retry.");
  await request({...details,op:"submit",id:ticket.id,draft:input.draft===true});
  const saved=await verify();
  if(!saved.verified || saved.id!==ticket.id)throw Error("Could not verify the saved clip. Retry verification.");
  return saved;
}

export default function QuickTransfer(){
  const [message,setMessage]=useState("Connecting to your private Film Vault…");
  const [signIn,showLogin]=useState(false);
  useEffect(()=>{
    let active=true;
    const host=window as QuickHost;
    async function boot(){
      try{
        const data=await request();
        if(!active)return;
        if(!data.owner)throw Error("Commissioner access required.");
        const params=new URLSearchParams(location.search);
        if(params.has("verify")){
          const matches=data.clips.filter((c:Metadata)=>c.season===Number(params.get("season"))&&c.week===Number(params.get("week"))&&c.team===params.get("team")&&c.title===params.get("title")&&c.match===params.get("match"));
          if(matches.length!==1){setMessage("No unique match. Check Commissioner Review. Nothing was submitted.");return;}
          const clip=matches[0];
          const saved=await request({op:"readback",id:clip.id});
          if(!saved.verified||saved.id!==clip.id)throw Error("Could not verify this private clip.");
          setMessage("✓ Verified privately · "+clip.team+" · "+clip.title+" · Week "+clip.week+" · "+clip.match);
          return;
        }
        host.genesisPrivateCheck=async input=>{
          const {title,player,team,match,note,season,week,digest}=input;
          try{return JSON.stringify(await request({op:"quickCheck",title,player,team,match,note,season,week,digest}));}
          catch(e){return JSON.stringify({error:e instanceof Error?e.message:"Private lookup failed."});}
        };
        host.genesisPrivateDraft=async input=>{
          const {title,player,team,match,note,season,week,digest}=input;
          const read=()=>request({op:"quickCheck",title,player,team,match,note,season,week,digest});
          try{
            const receipt=await read();
            if(!receipt.verified)throw Error("Verify this clip before adding it to the ballot.");
            await request({op:"draft",id:receipt.id,season,week,add:true});
            return JSON.stringify(await read());
          }catch(e){return JSON.stringify({error:e instanceof Error?e.message:"Check the private ballot draft."});}
        };
        host.genesisPrivateUpload=async input=>{
          try{
            setMessage("Checking "+input.team+" · "+input.title);
            const saved=await upload(input);
            if(active)setMessage("Private clip verified. Nothing was posted to Discord.");
            return JSON.stringify(saved);
          }catch(error){
            const message=error instanceof Error?error.message:"Could not save this nomination.";
            if(active)setMessage(message);
            return JSON.stringify({error:message});
          }
        };
        setMessage("Connected. Quick Highlights will verify each private nomination.");
      }catch(error){
        if(active){showLogin(true);setMessage(error instanceof Error?error.message:"Connection failed.");}
      }
    }
    void boot();
    return ()=>{active=false;delete host.genesisPrivateCheck;delete host.genesisPrivateUpload;delete host.genesisPrivateDraft;};
  },[]);
  return <main style={{background:"#0b141f",color:"#eff4f8",minHeight:"100vh",padding:"36px",fontFamily:"system-ui"}}>
    <strong style={{color:"#f7c359",letterSpacing:"2px"}}>GENESIS / QUICK HIGHLIGHTS</strong>
    <h1 style={{fontSize:24}}>Private Nominations</h1>
    <p role="status" style={{color:message.startsWith("✓")?"#63e2cd":"inherit"}}>{message}</p>
    {signIn && <a style={{color:"#63e2cd"}} href="/login?redirect=%2Ffilm-vault%2Fquick">Sign In To Genesis</a>}
  </main>;
}
