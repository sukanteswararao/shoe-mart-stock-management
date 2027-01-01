"use client";
import { useCallback,useEffect,useRef,useState } from "react";
type Status={configured:boolean;ready?:boolean;verified?:boolean;reason?:string;model?:string;activeModel?:string};
const explanations:Record<string,string>={
  "key-not-configured":"Gemini key missing on this server", "key-rejected":"Gemini rejected the key",
  "key-format-invalid":"Invalid Gemini key format", "quota-limited":"Gemini quota reached",
  "model-unavailable":"Gemini model unavailable", "vision-unreachable":"Cannot reach Google Gemini",
  "request-rejected":"Gemini request rejected", "service-unavailable":"Gemini service unavailable",
  "invalid-response":"Gemini response could not be read", "origin-not-allowed":"Scanner request blocked",
};
let lastVerified: {status:Status;at:number}|undefined;
export function VisionStatus(){
  const [status,setStatus]=useState<Status>();
  const [checking,setChecking]=useState(false);
  const mounted=useRef(false);
  const apply=useCallback((incoming:Status,fromGet=false)=>{
    if(!mounted.current || typeof incoming.configured!=="boolean")return;
    if(incoming.verified && incoming.ready!==false)lastVerified={status:incoming,at:Date.now()};
    else if(!incoming.configured || incoming.ready===false || !fromGet)lastVerified=undefined;
    // A Vercel request may go to a different/cold worker. Don't erase a
    // recent real successful response merely because that worker is new.
    const recent=lastVerified&&Date.now()-lastVerified.at<10*60*1000;
    setStatus(fromGet && incoming.configured && incoming.ready!==false && recent
      ? {...incoming,...lastVerified!.status,verified:true} : incoming);
  },[]);
  const verify=useCallback(async()=>{
    setChecking(true);
    try{
      const r=await fetch("/api/scan-label",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({verify:true}),signal:AbortSignal.timeout(35000)});
      const data=await r.json();
      apply({configured:data.configured??true,ready:data.ready??false,verified:data.verified===true,reason:data.reason,model:data.model,activeModel:data.activeModel});
    }catch{apply({configured:true,ready:false,verified:false,reason:"vision-unreachable"});}
    finally{if(mounted.current)setChecking(false);}
  },[apply]);
  useEffect(()=>{
    mounted.current=true;
    const controller=new AbortController();
    const refresh=()=>fetch("/api/scan-label",{signal:controller.signal,cache:"no-store"})
      .then(r=>r.ok?r.json():null).then(r=>{if(r)apply(r,true)}).catch(()=>{});
    const event=(e:Event)=>{const detail=(e as CustomEvent<Status>).detail;if(detail)apply(detail);else void refresh();};
    void refresh();
    window.addEventListener("vision-health",event);
    const periodic=setInterval(refresh,60000);
    return ()=>{mounted.current=false;controller.abort();window.removeEventListener("vision-health",event);clearInterval(periodic)};
  },[apply]);
  const label=checking?"Verifying Google Gemini…":!status?"Checking scanner…":!status.configured?"Gemini key missing · Local OCR":status.ready===false?`${explanations[status.reason||""]||"Gemini unavailable"} · Local OCR`:status.verified?"Gemini verified + OCR":"Gemini configured · Not yet verified";
  return <div className="vision-health"><span role="status" className="scan-engine" data-ready={status?.configured===true&&status.ready!==false&&status.verified===true}>{label}</span>
    {status?.configured && <button type="button" className="btn" onClick={()=>void verify()} disabled={checking}>{checking?"Checking…":status.verified?"Recheck Gemini":"Verify Gemini"}</button>}</div>;
}
