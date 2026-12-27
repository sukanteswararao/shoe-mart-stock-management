"use client";

import { useEffect, useRef, useState } from "react";
import { Crop, ScanLine, X } from "lucide-react";
import { Region, clamp, cropPhoto, whole } from "@/lib/stickerImage";

export function StickerPicker({file,regions,accept,cancel}:{
  file:Blob; regions:Region[]; accept:(file:Blob)=>void; cancel:()=>void
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [url,setUrl]=useState("");
  const [selected,setSelected]=useState<Region>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const origin=useRef<{x:number;y:number} | null>(null);
  useEffect(()=>{
    const el=ref.current!;
    const src=URL.createObjectURL(file);
    const id=requestAnimationFrame(()=>setUrl(src));
    el.showModal();
    return ()=>{cancelAnimationFrame(id);URL.revokeObjectURL(src);el.close();};
  },[file]);
  function point(e:React.PointerEvent<HTMLDivElement>) {
    const r=e.currentTarget.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)};
  }
  function move(e:React.PointerEvent<HTMLDivElement>) {
    const a=origin.current;
    if(!a) return;
    const b=point(e);
    setSelected({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)});
  }
  async function read(box:Region) {
    setBusy(true);
    try {accept(box===whole ? file : await cropPhoto(file,box));}
    catch {setError("Select a larger area or take a closer photo.");setBusy(false);}
  }
  const style=(r:Region)=>({left:r.x*100+"%",top:r.y*100+"%",width:r.w*100+"%",height:r.h*100+"%"});
  return <dialog ref={ref} className="editor picker" aria-label="Choose sticker" onCancel={e=>{e.preventDefault();cancel();}}>
    <div className="editor-head"><h2>Choose one sticker</h2><button className="icon" type="button" aria-label="Cancel crop" onClick={cancel}><X size={18}/></button></div>
    <p>{regions.length ? "Tap a highlighted label or drag around one sticker." : "Drag around the sticker to read it again."}</p>
    <div className="crop-stage" onPointerDown={e=>{
      if(e.target!==e.currentTarget) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      origin.current=point(e);setSelected(undefined);setError("");
    }} onPointerMove={move} onPointerUp={e=>{move(e);origin.current=null;}} onPointerCancel={()=>{origin.current=null;}}>
      {url && /* eslint-disable-next-line @next/next/no-img-element */
        <img src={url} alt="Select a box label" draggable={false}/>}
      {!selected && regions.map((box,i)=><button key={i} type="button" className="crop-box" style={style(box)}
        aria-label={"Sticker "+(i+1)} onClick={()=>setSelected(box)}>{i+1}</button>)}
      {selected && <span className="crop-box selected" style={style(selected)}/>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="editor-foot">
      {(selected || regions.length<2) && <button className="btn" type="button" disabled={busy} onClick={()=>selected ? setSelected(undefined) : setSelected(whole)}><Crop size={18}/>{selected?"Reset":"Full photo"}</button>}
      <button className="btn primary" type="button" disabled={!selected || busy || selected.w<.02 || selected.h<.02} onClick={()=>selected && read(selected)}><ScanLine size={18}/>Read sticker</button>
    </div>
  </dialog>;
}
