"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { formatINR, isSize, normalizeSize } from "@/lib/inventory";
import { sortedSizes, suggestedSizes, priceTotals } from "@/lib/productDetails";
import type { Product } from "@/lib/types";

export function SizeMatrix({ counts, setCounts }: {counts:Record<string,number>; setCounts:(counts:Record<string,number>)=>void}) {
  const [custom,setCustom]=useState("");
  const [error,setError]=useState("");
  function add() {
    const size=normalizeSize(custom);
    if(!isSize(size)) { setError("Enter a size like 7, 6.5, K8 or M3."); return; }
    setCounts({...counts,[size]:counts[size]??0}); setCustom(""); setError("");
  }
  function range(values:string[]) {
    setCounts({...Object.fromEntries(values.map(s=>[s,0])),...counts});
  }
  return <div className="size-manager">
    <div className="between"><h3>Sizes &amp; quantities</h3><span className="count">{Object.values(counts).reduce((n,q)=>n+q,0)} pairs</span></div>
    <div className="size-presets">
      <button type="button" className="btn" onClick={()=>range(suggestedSizes.slice(0,14))}>1–14</button>
      <button type="button" className="btn" onClick={()=>range(suggestedSizes.slice(14))}>K5–K13</button>
      <button type="button" className="btn" onClick={()=>range(["M1","M2","M3","M4","M5"])}>M1–M5</button>
    </div>
    <div className="size-grid managed-sizes">{sortedSizes(Object.keys(counts)).map(s=><div className="size-cell" key={s} data-filled={counts[s]>0}>
      <div className="between"><strong>{s}</strong><button type="button" className="size-remove" aria-label={"Remove size "+s} disabled={counts[s]>0} onClick={()=>{const next={...counts};delete next[s];setCounts(next);}}><X size={13}/></button></div>
      <input className="field" aria-label={"Quantity for size "+s} type="number" min="0" step="1" inputMode="numeric" value={counts[s]} onChange={e=>setCounts({...counts,[s]:Math.max(0,Number(e.target.value))})}/>
    </div>)}</div>
    <div className="lookup"><input className="field" aria-label="Custom size" placeholder="Custom size" value={custom} onChange={e=>setCustom(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add();}}}/>
      <button type="button" className="btn" onClick={add}><Plus size={16}/>Add</button></div>
    {error&&<p className="problem">{error}</p>}
  </div>;
}
export function PricingSummary({product,counts}:{product:Product;counts:Record<string,number>}) {
  const t=priceTotals(product,counts);
  return <section className="price-summary"><h3>Stock valuation</h3>
    <div className="valuation-grid">
      {([["Total pairs",String(t.pairs)],["Purchase value",formatINR(t.purchase)],["Retail value",formatINR(t.retail)],["MRP value",formatINR(t.mrp)],["Profit / pair",formatINR(t.profitPerPair)],["Potential gross profit",formatINR(t.profit)],["GST in purchase",formatINR(t.purchaseGst)],["GST in retail",formatINR(t.retailGst)],["Retail excl. GST",formatINR(t.retailExGst)]]).map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div><small>Prices include GST. Gross profit is before expenses and GST accounting.</small>
  </section>;
}
