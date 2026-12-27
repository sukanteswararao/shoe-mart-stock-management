"use client";

import { Camera, ImagePlus, Minus, Plus, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { compressPhoto } from "@/lib/photo";
import { isSize, normalizeSize } from "@/lib/inventory";
import { Line, newProduct } from "@/lib/stock";

export function LooseEntry({ busy, save }: {busy:boolean; save:(lines:Line[])=>Promise<boolean>}) {
  const [photo,setPhoto] = useState<Blob>();
  const [url,setUrl] = useState("");
  const [reading,setReading] = useState(false);
  const [name,setName] = useState("");
  const [colour,setColour] = useState("");
  const [rate,setRate] = useState("");
  const [cost,setCost] = useState("");
  const [custom,setCustom] = useState("");
  const [counts,setCounts] = useState<Record<string,number>>({"5":0,"6":0,"7":0,"8":0,"9":0,"10":0});
  const [error,setError] = useState("");
  const pairs = Object.values(counts).reduce((n,v)=>n+v,0);
  useEffect(()=>()=>{ if (url) URL.revokeObjectURL(url); },[url]);

  async function pick(e:React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    setError("");
    try {
      const blob = await compressPhoto(file);
      setPhoto(blob);
      setUrl(URL.createObjectURL(blob));
    } catch { setError("Photo unavailable. Choose a JPEG or WebP photo."); }
    finally { setReading(false); }
  }

  function adjust(s:string,n:number) {
    setCounts(prev=>({...prev,[s]:Math.max(0,(prev[s] || 0)+n)}));
    setError("");
  }
  function addSize() {
    const s = normalizeSize(custom);
    if (!isSize(s)) return setError("Enter a size like 11, 6.5, K8 or XL.");
    adjust(s,1);
    setCustom("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!photo || !name.trim() || !pairs) return setError("Add a photo, model name and at least one pair.");
    const product = newProduct({itemType:"Loose",qualityTier:"Normal",company:"Loose",model:name.trim(),
      article:name.trim(),colour:colour.trim(),mrp:Number(rate),purchasePrice:Number(cost)});
    const lines = Object.entries(counts).filter(([,n])=>n>0).map(([size,quantity],i)=>({
      product, size, quantity, photo:i===0 ? photo : undefined, code:"",price:Number(rate)
    }));
    await save(lines);
  }
  return <form onSubmit={submit}>
    <div className="section-heading"><h1>Add Loose Item</h1><span className="count">{pairs} pairs</span></div>
    <fieldset className="counter loose-entry" disabled={busy || reading}>
      <div className="panel">
        <div className="loose-photo">
          {url ? /* eslint-disable-next-line @next/next/no-img-element */
            <img src={url} alt="Loose footwear preview"/> : <Camera size={42}/>}
          {reading && <span>Preparing photo…</span>}
        </div>
        <div className="alternates">
          <label className="btn primary"><Camera size={18}/>Camera<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={pick}/></label>
          <label className="btn"><ImagePlus size={18}/>Gallery<input className="sr-only" type="file" accept="image/*" onChange={pick}/></label>
        </div>
        <div className="form-grid">
          <label>Model name *<input required className="field" value={name} onChange={e=>setName(e.target.value)}/></label>
          <label>Colour<input className="field" value={colour} onChange={e=>setColour(e.target.value)}/></label>
          <label>Sticker rate ₹ *<input className="field" type="number" min=".01" step=".01" required inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/></label>
          <label>Purchase price ₹<input className="field" type="number" min="0" step=".01" inputMode="decimal" value={cost} onChange={e=>setCost(e.target.value)}/></label>
        </div>
      </div>
      <div className="panel">
        <h2>Sizes & pairs</h2>
        <div className="loose-sizes">{Object.entries(counts).map(([s,n])=>
          <div key={s} data-picked={n>0}>
            <button type="button" onClick={()=>adjust(s,1)} aria-label={"Size "+s}>{s}</button>
            <div className="stepper">
              <button type="button" disabled={!n} aria-label={"Remove size "+s} onClick={()=>adjust(s,-1)}><Minus size={16}/></button>
              <b>{n}</b>
              <button type="button" aria-label={"Add size "+s} onClick={()=>adjust(s,1)}><Plus size={16}/></button>
            </div>
          </div>)}</div>
        <div className="lookup"><input className="field" value={custom} placeholder="Custom size" aria-label="Custom size"
          onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addSize();}}}
          onChange={e=>setCustom(e.target.value)}/>
          <button type="button" className="btn" onClick={addSize}><Plus size={17}/>Add size</button></div>
        {error && <p role="alert" className="problem">{error}</p>}
        <button className="btn primary confirm"><Check size={18}/>{busy ? "Saving…" : "Save loose item · "+pairs+" pairs"}</button>
      </div>
    </fieldset>
  </form>;
}
