"use client";

import { Camera, ImagePlus, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { compressPhoto } from "@/lib/photo";
import { inspectProductPhoto } from "@/lib/scanner";
import { identity, Line, newProduct, validateProduct } from "@/lib/stock";
import { checkCounts, sizeCounts, sortedSizes } from "@/lib/productDetails";
import { normalizeSize } from "@/lib/inventory";
import type { Product } from "@/lib/types";
import { VisionStatus } from "./VisionStatus";
import { PricingSummary, SizeMatrix } from "./SizeMatrix";

export function LooseEntry({ busy, products, save }: {busy:boolean; products:Product[]; save:(lines:Line[])=>Promise<boolean>}) {
  const [photo,setPhoto] = useState<Blob>();
  const [url,setUrl] = useState("");
  const [reading,setReading] = useState(false);
  const [product,setProduct] = useState(()=>newProduct({itemType:"Loose",qualityTier:"Normal",company:"Loose"}));
  const [counts,setCounts] = useState(()=>sizeCounts(product,true));
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const seq=useRef(0);
  const pairs = Object.values(counts).reduce((n,v)=>n+v,0);
  useEffect(()=>()=>{ if (url) URL.revokeObjectURL(url); },[url]);
  useEffect(()=>()=>{seq.current++;},[]);

  async function pick(e:React.ChangeEvent<HTMLInputElement>) {
    const file=e.target.files?.[0];
    e.target.value="";
    if(!file)return;
    const request=++seq.current;
    setReading(true);setError("");setNotice("");setPhoto(undefined);setUrl("");
    const fresh=newProduct({itemType:product.itemType,qualityTier:product.qualityTier,company:product.itemType==="Loose"?"Loose":""});
    setProduct(fresh);setCounts(sizeCounts(fresh,true));
    try {
      const blob=await compressPhoto(file);
      if(seq.current!==request)return;
      setPhoto(blob);setUrl(URL.createObjectURL(blob));
      const result=await inspectProductPhoto(file);
      if(seq.current!==request)return;
      const name=result.model || result.article || "";
      const p={...fresh,model:name,article:result.article || name,colour:result.colour || "",
        company:fresh.itemType==="Loose"?"Loose":result.company || "",brand:result.company || "",
        mrp:result.mrp || 0,sellingPrice:result.mrp || 0};
      const existing=products.find(candidate=>identity(candidate)===identity(p));
      const detected=normalizeSize(result.size);
      const options=sortedSizes([...Object.keys(sizeCounts(p,true)),...(result.sizeOptions || []),...(existing?.sizeOptions || []),detected]);
      setProduct({...p, purchasePrice:existing?.purchasePrice ?? 0, sellingPrice:existing?.sellingPrice || p.sellingPrice,
        gstRate:existing?.gstRate ?? 0});
      setCounts(Object.fromEntries(options.map(s=>[s,0])));
      setNotice(name || result.colour ? "Photo analysed. Check the details and enter quantities." : "No clear model or colour detected. Enter the details manually.");
    } catch { if(seq.current===request)setNotice("Could not analyse the photo. Enter the details manually or retry."); }
    finally {if(seq.current===request)setReading(false);}
  }
  function text(key:"model"|"article"|"company"|"colour",label:string,required=false) {
    return <label>{label}<input required={required} className="field" value={product[key]} onChange={e=>setProduct(p=>({...p,[key]:e.target.value}))}/></label>;
  }
  function price(key:"mrp"|"sellingPrice"|"purchasePrice"|"gstRate",label:string,required=false) {
    return <label>{label}<input className="field" type="number" min={key==="sellingPrice"?.01:0} max={key==="gstRate"?100:undefined} step=".01" required={required} inputMode="decimal"
      value={product[key] || ""} placeholder="0" onChange={e=>{const value=Number(e.target.value);setProduct(p=>({...p,[key]:value,...(key==="mrp"&&p.sellingPrice===p.mrp?{sellingPrice:value}:{})}));}}/></label>;
  }
  async function submit(e:React.FormEvent) {
    e.preventDefault();setError("");
    try {
      if(!photo || !product.model.trim() || !product.colour.trim() || !pairs) throw Error("Add a photo, model, colour and at least one pair.");
      if(product.itemType==="Box"&&!product.company.trim())throw Error("Enter the company or brand.");
      const p={...product,article:product.article.trim()||product.model.trim(),brand:product.company,
        gstRate:product.gstRate ?? 0,sizeOptions:Object.keys(counts)};
      checkCounts(counts);validateProduct(p);
      if(!p.sellingPrice)throw Error("Enter the retail selling price.");
      const lines=Object.entries(counts).filter(([,n])=>n>0).map(([size,quantity],i)=>({product:p,size,quantity,photo:i===0?photo:undefined,code:"",price:p.sellingPrice}));
      await save(lines);
    }catch(err){setError(err instanceof Error?err.message:"Check product details.");}
  }
  return <form onSubmit={submit}>
    <div className="section-heading"><h1>Add Product Photo</h1><span className="count">{pairs} pairs</span></div>
    <fieldset className="counter loose-entry photo-entry" disabled={busy || reading}>
      <div className="panel">
        <div><VisionStatus/></div>
        <div className="alternates">{(["Loose","Box"] as const).map(type=><button type="button" className={"btn "+(product.itemType===type?"primary":"")} aria-pressed={product.itemType===type} key={type} onClick={()=>setProduct(p=>({...p,itemType:type,company:type==="Loose"?"Loose":p.company==="Loose"?"":p.company,qualityTier:type==="Loose"?"Normal":"Company"}))}>{type}</button>)}</div>
        <div className="loose-photo">
          {url ?
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={url} alt="Footwear photo preview"/> : <Camera size={42}/>}
          {reading && <span>Analysing current photo…</span>}
        </div>
        <div className="alternates">
          <label className="btn primary"><Camera size={18}/>Camera<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={pick}/></label>
          <label className="btn"><ImagePlus size={18}/>Gallery<input className="sr-only" type="file" accept="image/*" onChange={pick}/></label>
        </div>
        {notice&&<p role="status" className="subline">{notice}</p>}
        <div className="form-grid">
          {text("model","Model name / number *",true)}{text("colour","Colour *",true)}
          {product.itemType==="Box"&&<>{text("company","Company *",true)}{text("article","Article number")}</>}
          {price("mrp","MRP (₹)")}{price("sellingPrice","Retail price (₹) *",true)}
          {price("purchasePrice","Purchase cost (₹)")}{price("gstRate","GST % (included)")}
        </div>
      </div>
      <div className="panel">
        <SizeMatrix counts={counts} setCounts={setCounts}/>
        <PricingSummary product={product} counts={counts}/>
        {error&&<p role="alert" className="problem">{error}</p>}
        <button className="btn primary confirm"><Check size={18}/>{busy?"Saving…":"Save product · "+pairs+" pairs"}</button>
      </div>
    </fieldset>
  </form>;
}
