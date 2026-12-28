"use client";

import { useEffect,useRef,useState } from "react";
import { ArrowUpRight, Bell, CalendarClock, Check, ChevronLeft, CircleHelp, Clipboard, Footprints, MessageCircle, Package, Send, Settings, Sparkles, X } from "lucide-react";
import type { Product, Sale } from "@/lib/types";
import { istDay, lowStock, money, reportPreview, saleSummary, salesInRange, shiftDay } from "@/lib/automation";
import { answerShop } from "@/lib/shopAssistant";
import { openWhatsAppChat } from "@/lib/whatsapp";
import "./puppy.css";

type Message={role:"user"|"assistant";text:string};
type Status={enabled:boolean;credentials:boolean;schedule:string;recipient:string|null};
function Puppy({walking=false}:{walking?:boolean}) {
  return <span className={"milo-dog"+(walking?" walking":"")} aria-hidden="true">
    <span className="milo-shadow"/><span className="milo-tail"/><span className="milo-body"/>
    <span className="milo-leg leg1"/><span className="milo-leg leg2"/>
    <span className="milo-leg leg3"/><span className="milo-leg leg4"/>
    <span className="milo-head"><span className="milo-ear"/><span className="milo-eye"/>
      <span className="milo-muzzle"/><span className="milo-nose"/><span className="milo-collar"/><span className="milo-tag"/></span>
  </span>;
}
const suggestions=[{text:"Today's sales",Icon:CalendarClock},{text:"Low stock",Icon:Bell},{text:"Weekly top sellers",Icon:Package},{text:"Profit this month",Icon:Sparkles}];
export function ShopAssistant({products,sales,ready,hidden,onReport}:{products:Product[];sales:Sale[];ready:boolean;hidden:boolean;onReport:()=>void}) {
  const [open,setOpen]=useState(false);
  const [view,setView]=useState<"chat"|"setup">("chat");
  const [walk,setWalk]=useState(true);
  const [status,setStatus]=useState<Status|null>(null);
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [copied,setCopied]=useState(false);
  const [aiAvailable,setAiAvailable]=useState(false);
  const [aiCode,setAiCode]=useState("");
  const [aiEnabled,setAiEnabled]=useState(false);
  const [asking,setAsking]=useState(false);
  const log=useRef<HTMLDivElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const launch=useRef<HTMLButtonElement>(null);
  const day=ready?istDay():"";
  const today=day?salesInRange(sales,day+"T00:00:00+05:30",shiftDay(day,1)+"T00:00:00+05:30"):[];
  const s=saleSummary(today,products);
  const low=lowStock(products);
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    fetch("/api/automation/status",{signal:controller.signal,cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>{if(data)setStatus(data)}).catch(()=>{});
    fetch("/api/assistant",{signal:controller.signal,cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>setAiAvailable(!!data?.available)).catch(()=>{});
    return ()=>controller.abort();
  },[open,view]);
  useEffect(()=>{
    if(open && view==="chat" && log.current)log.current.scrollTo({top:messages.length?log.current.scrollHeight:0,behavior:messages.length?"smooth":"instant"});
  },[messages,open,view]);
  useEffect(()=>{
    if(!open)return;
    const handler=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);launch.current?.focus();}};
    window.addEventListener("keydown",handler);
    return ()=>window.removeEventListener("keydown",handler);
  },[open]);
  async function ask(text:string) {
    const question=text.trim();
    if(!question||asking)return;
    const local=ready?answerShop(question,products,sales):"Your live shop data is not available yet. Refresh inventory and try again.";
    setInput("");
    setMessages(old=>[...old,{role:"user",text:question}]);
    if(!aiEnabled || !aiCode || !aiAvailable || !ready) {
      setMessages(old=>[...old,{role:"assistant",text:local}]);
      return;
    }
    setAsking(true);
    try {
      const facts=[local,answerShop("Today's sales",products,sales),answerShop("Weekly top sellers",products,sales),answerShop("Low stock",products,sales)].join("\n\n").slice(0,10000);
      const res=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+aiCode},body:JSON.stringify({question,facts,history:messages.slice(-6)})});
      const data=await res.json();
      setMessages(old=>[...old,{role:"assistant",text:res.ok?data.answer:local+"\n\nCloud AI: "+(data.error||"unavailable")+"; showing local answer."}]);
    } catch {
      setMessages(old=>[...old,{role:"assistant",text:local+"\n\nCloud AI unavailable; showing local answer."}]);
    } finally {setAsking(false)}
  }
  function close(){setOpen(false);launch.current?.focus()}
  function shareToday(){
    let phone:string|undefined;
    try{phone=localStorage.getItem("shoe_mart_whatsapp_number")||undefined}catch{}
    openWhatsAppChat(reportPreview(today,products,"Today's sales"),phone);
  }
  if(hidden)return null;
  return <>
    {!open && <div className={"milo-lane "+(walk?"roaming":"")}>
      <button ref={launch} className="milo-launch" aria-label="Open Milo shop assistant" onClick={()=>{setView("chat");setOpen(true)}}>
        <Puppy walking={walk}/><span className="milo-bubble"><Sparkles size={13}/> Ask Milo{ready&&low.length>0&&<b>{low.length}</b>}</span>
      </button>
    </div>}
    {open && <aside className="milo-panel" aria-label="Milo shop assistant">
      <header className="milo-header">
        <div className="milo-avatar"><Puppy/></div>
        <div><strong>Milo</strong><small><i className={ready?"connected":""}/>{ready?"Live shop data":"Connecting to shop"}</small></div>
        <div className="milo-head-actions"><button aria-label="Automation setup" title="Automation setup" onClick={()=>setView(view==="setup"?"chat":"setup")}><Settings size={19}/></button><button aria-label="Close assistant" onClick={close}><X size={20}/></button></div>
      </header>
      {view==="setup"?<div className="milo-setup">
        <button className="milo-back" onClick={()=>setView("chat")}><ChevronLeft size={17}/> Back to chat</button>
        <h2>WhatsApp automation</h2>
        <div className="milo-connection"><span className={"milo-pill "+(status?.enabled?"green":"amber")}>{status?.enabled?"Configured · verify delivery":status?.credentials?"Paused":"Setup required"}</span><small>{status?.recipient?"Recipient ending "+status.recipient:"Uses your saved report number"}</small></div>
        <div className="milo-schedule"><CalendarClock size={24}/><div><b>Nightly sales report</b><p>10:00 PM IST · Every day</p></div></div>
        <div className="milo-schedule"><Bell size={24}/><div><b>Low-stock alerts</b><p>Model and size · 1–3 pairs remaining</p></div></div>
        <div className="milo-setup-note"><CircleHelp size={17}/><p>{status?.enabled?"The server is configured. Check the job queue to verify scheduler runs and message acceptance.":"Automatic sending needs a WhatsApp Business sender, approved templates, private server credentials and the Supabase scheduler. Manual reports still work."}</p></div>
        <button className="milo-wide" disabled={!ready} onClick={shareToday}><MessageCircle size={18}/> Preview today&apos;s WhatsApp report <ArrowUpRight size={16}/></button>
        <label className="milo-motion"><Footprints size={18}/><span>Walk around website</span><input type="checkbox" checked={walk} onChange={e=>setWalk(e.target.checked)}/></label>
        <section className="milo-ai"><h3><Sparkles size={16}/> Cloud AI chat</h3><p>{aiAvailable?"Optional conversational AI sends selected shop summaries to the configured model. It cannot modify stock or send messages.":"Local Q&A works without an API key. Configure a model and private access code to enable full AI chat."}</p>{aiAvailable&&<><input className="field" type="password" autoComplete="off" placeholder="Private assistant access code" aria-label="Assistant access code" value={aiCode} onChange={e=>{setAiCode(e.target.value);setAiEnabled(false)}}/><label className="milo-motion"><span>Use cloud AI for chat</span><input type="checkbox" checked={aiEnabled} disabled={aiCode.length<24} onChange={e=>setAiEnabled(e.target.checked)}/></label></>}</section><button className="milo-wide subtle" onClick={()=>{close();onReport()}}>Open full reports <ArrowUpRight size={16}/></button>
      </div>:<>
        <div className="milo-log" ref={log} role="log" aria-live="polite">
          {!messages.length&&<div className="milo-welcome">
            <div className="milo-wave"><Puppy walking/></div>
            <h2>Hi! I&apos;m Milo.</h2><p>Your little shop assistant. What can I find for you?</p>
            <div className="milo-mini-stats"><button disabled={!ready} onClick={()=>ask("Today's sales")}><small>Today&apos;s sales</small><strong>{ready?money(s.revenue):"—"}</strong></button><button disabled={!ready} onClick={()=>ask("Low stock")}><small>Low stock entries</small><strong>{ready?low.length:"—"}</strong></button></div>
            <div className="milo-prompts">{suggestions.map(({text,Icon})=><button key={text} onClick={()=>ask(text)}><Icon size={16}/>{text}<ArrowUpRight size={13}/></button>)}</div>
          </div>}
          {messages.map((m,i)=><div key={i} className={"milo-message "+m.role}><span>{m.role==="assistant"?"Milo":"You"}</span><p>{m.text}</p>{m.role==="assistant"&&<button className="milo-copy" aria-label="Copy answer" onClick={async()=>{try{await navigator.clipboard.writeText(m.text);setCopied(true);setTimeout(()=>setCopied(false),1500)}catch{}}}>{copied?<Check size={14}/>:<Clipboard size={14}/>}</button>}</div>)}
        </div>
        {asking&&<p className="milo-footer">Thinking…</p>}
        {messages.length>0&&<div className="milo-quick"><button disabled={asking} onClick={()=>setMessages([])}>New chat</button><button onClick={()=>ask("Low stock")}>Low stock</button><button onClick={()=>setView("setup")}>Automation</button></div>}
        <form className="milo-input" onSubmit={e=>{e.preventDefault();ask(input)}}>
          <input ref={field} value={input} onChange={e=>setInput(e.target.value)} placeholder="Ask about your stock…" aria-label="Ask Milo a question" maxLength={500}/>
          <button type="submit" aria-label="Send question" disabled={!input.trim() || asking}><Send size={18}/></button>
        </form>
        <p className="milo-footer">{aiEnabled?"Cloud AI · Check suggestions against records":"Local shop answers · Read-only"}</p>
      </>}
    </aside>}
  </>;
}
