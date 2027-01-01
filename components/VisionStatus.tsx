"use client";
import { useEffect,useState } from "react";
type Status={configured:boolean;ready?:boolean;verified?:boolean};
export function VisionStatus(){
  const [status,setStatus]=useState<Status>();
  useEffect(()=>{
    const controller=new AbortController();
    const refresh=()=>fetch("/api/scan-label",{signal:controller.signal,cache:"no-store"})
      .then(r=>r.ok?r.json():null).then(r=>{if(r)setStatus(r)}).catch(()=>{});
    void refresh();
    window.addEventListener("vision-health",refresh);
    const periodic=setInterval(refresh,60000);
    return ()=>{controller.abort();window.removeEventListener("vision-health",refresh);clearInterval(periodic)};
  },[]);
  const label=!status?"Checking scanner...":!status.configured?"Local OCR":status.ready===false?"Gemini unavailable - Local OCR":status.verified?"Gemini Vision + OCR":"Gemini configured - unverified";
  return <span className="scan-engine" data-ready={status?.configured===true&&status.ready!==false&&status.verified===true}>{label}</span>;
}
