"use client";

import {useEffect,useRef,useState} from "react";
import {Banknote, Smartphone, X} from "lucide-react";
import {PaymentMode} from "@/lib/types";
import {Line} from "@/lib/stock";
import {formatINR,getAvailableForSize,getProductDisplayName} from "@/lib/inventory";
import {Thumbnail} from "./Sneaker";

export function Checkout({lines,close,confirm,saving}:{
  lines:Line[];close:()=>void;confirm:(lines:Line[])=>Promise<boolean>;saving:boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [payment,setPayment] = useState<PaymentMode>("Cash");
  const [received,setReceived] = useState(false);
  const [prices,setPrices] = useState(lines.map(l=>String(l.price ?? l.product.sellingPrice)));
  const total = lines.reduce((sum,l,i)=>sum + l.quantity * Math.round(Number(prices[i])*100),0)/100;
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog className="editor" ref={dialog} aria-label="Review sale" onCancel={e=>{e.preventDefault();if(!saving)close();}}>
    <form onSubmit={async e=>{
      e.preventDefault();
      if (saving || (payment==="UPI" && !received)) return;
      await confirm(lines.map((l,i)=>({...l,price:Number(prices[i]),paymentMode:payment})));
      close();
    }}>
      <div className="editor-head"><h2>Review sale</h2>
        <button type="button" className="icon" disabled={saving} aria-label="Close" onClick={close}><X size={18}/></button>
      </div>
      <div className="editor-body">
        {lines.map((l,i)=><div key={i} className="bill-line">
          <Thumbnail url={l.product.photoUrl} category={l.product.category}/>
          <div><strong>{getProductDisplayName(l.product)} {l.product.itemType==="Box" && "#"+l.product.article}</strong>
            <p>{l.product.colour} · Size {l.size} × {l.quantity}</p>
            <small>MRP {l.product.mrp ? formatINR(l.product.mrp) : "—"} · {getAvailableForSize(l.product,l.size)} in stock</small>
          </div>
          <label>Price ₹ / pair<input className="field" required disabled={saving} type="number" step="0.01" min="0.01" inputMode="decimal"
            value={prices[i]} onChange={e=>{setPrices(prices.map((p,j)=>i===j?e.target.value:p));setReceived(false);}}/></label>
        </div>)}
        <div className="alternates">
          {(["Cash","UPI"] as const).map(m=><button key={m} type="button" aria-pressed={payment===m} disabled={saving}
            className={"btn "+(payment===m?"primary":"")} onClick={()=>{setPayment(m);setReceived(false);}}>
            {m==="Cash"?<Banknote size={19}/>:<Smartphone size={19}/>}{m}</button>)}
        </div>
        {payment==="UPI" && <label className="toggle"><input required type="checkbox" checked={received} onChange={e=>setReceived(e.target.checked)}/> I verified {formatINR(total)} in my bank or UPI app</label>}
      </div>
      <div className="editor-foot"><button className="btn primary confirm" disabled={saving || (payment==="UPI" && !received)}>
        {saving ? "Saving…" : "Confirm Sale · "+formatINR(total)}
      </button></div>
    </form>
  </dialog>;
}
