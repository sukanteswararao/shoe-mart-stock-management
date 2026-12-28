import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import { cleanParameter, nightlyJobs, reportDay, salesRange, shiftDay } from "@/lib/automation";
import { mapDbProduct, mapDbSale } from "@/lib/inventory";
import { cleanWhatsAppPhone } from "@/lib/whatsapp";

export const maxDuration = 60;
type Job = {id:number;kind:"low"|"daily"|"daily_items";params:string[];attempts:number;product_id?:string;scope?:string;revision?:number;remaining?:number};
function secureEqual(a:string,b:string) {
  const x=Buffer.from(a), y=Buffer.from(b);
  return x.length===y.length && timingSafeEqual(x,y);
}
function config() {
  const phone = cleanWhatsAppPhone(process.env.WHATSAPP_REPORT_PHONE || process.env.NEXT_PUBLIC_REPORT_PHONE || "");
  const templates = {low:process.env.WHATSAPP_TEMPLATE_LOW || "shoe_mart_low_stock",daily:process.env.WHATSAPP_TEMPLATE_DAILY || "shoe_mart_nightly",daily_items:process.env.WHATSAPP_TEMPLATE_ITEMS || "shoe_mart_sales_items"};
  return {phone,templates,token:process.env.WHATSAPP_ACCESS_TOKEN,phoneId:process.env.WHATSAPP_PHONE_NUMBER_ID,
    version:process.env.WHATSAPP_GRAPH_VERSION,lang:process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US",
    url:process.env.NEXT_PUBLIC_SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY,start:process.env.AUTOMATION_START_DATE};
}
async function run(request: Request) {
  const secret=process.env.CRON_SECRET;
  if (!secret || secret.length<32 || !secureEqual(request.headers.get("authorization")||"", "Bearer "+secret))
    return Response.json({error:"Unauthorized"},{status:401});
  if (process.env.AUTOMATION_ENABLED!=="true") return Response.json({status:"disabled"});
  const c=config();
  if (!c.token || !c.phoneId || !/^\d+$/.test(c.phoneId) || !c.version || !/^v\d+\.\d+$/.test(c.version) ||
      !c.url || !c.key || !/^[1-9]\d{7,14}$/.test(c.phone) || !c.start || !/^\d{4}-\d{2}-\d{2}$/.test(c.start))
    return Response.json({error:"Automation credentials or start date missing"},{status:503});
  const db=createClient(c.url,c.key,{auth:{persistSession:false,autoRefreshToken:false}});
  const deadline=Date.now()+42000;
  try {
    // Each business day is 10 PM to 10 PM IST so sales after closing are not lost.
    // Process at most seven missing days per run; repeated runs catch up.
    const latest=reportDay();
    let first=latest;
    const previous=await db.from("sm_automation_jobs").select("job_key").eq("kind","daily").order("job_key",{ascending:false}).limit(1).maybeSingle();
    if (previous.error) throw Error("Report ledger unavailable");
    if (previous.data) first=shiftDay(previous.data.job_key.slice(6),1);
    else first=c.start;
    if(first<c.start) first=c.start;
    for (let day=first,n=0;day<=latest && n<7 && Date.now()<deadline;day=shiftDay(day,1),n++) {
      const range=salesRange(day);
      const sales=[],products=[];
      for(let offset=0;;offset+=500) {
        const result=await db.from("sales").select("*").gte("created_at",range.start).lt("created_at",range.end).order("created_at").order("id").range(offset,offset+499);
        if(result.error) throw Error("Unable to read sales");
        sales.push(...result.data); if(result.data.length<500)break;
      }
      // Current model names are looked up using existing IDs, including legacy sales.
      if(sales.length) for(let offset=0;;offset+=500) {
        const result=await db.from("products").select("*").order("id").range(offset,offset+499);
        if(result.error)throw Error("Unable to read products");
        products.push(...result.data.map(mapDbProduct)); if(result.data.length<500)break;
      }
      const lookup=new Map(products.map(p=>[p.id,p]));
      const rows=nightlyJobs(day,sales.map(s=>mapDbSale(s,lookup)),products);
      const result=await db.from("sm_automation_jobs").upsert(rows,{onConflict:"job_key",ignoreDuplicates:true});
      if(result.error)throw Error("Unable to queue report");
    }
    let processed=0,accepted=0;
    while(Date.now()<deadline-10000 && processed<20) {
      const claim=await db.rpc("sm_claim_automation_job");
      if(claim.error)throw Error("Queue claim failed");
      const j=claim.data?.[0] as Job|undefined;
      if(!j)break;
      processed++;
      // Recheck the size count before delivery; a rapid sale or rollback supersedes the older alert.
      if(j.kind==="low") {
        const check=await db.from("sm_alert_state").select("remaining,revision").eq("product_id",j.product_id).eq("scope",j.scope).maybeSingle();
        if(check.error)throw Error("Unable to check stock alert");
        if(!check.data || check.data.remaining!==j.remaining || Number(check.data.revision)!==Number(j.revision)) {
          const update=await db.from("sm_automation_jobs").update({status:"superseded"}).eq("id",j.id).eq("status","processing");
          if(update.error)throw Error("Unable to update queue");
          continue;
        }
      }
      let patch:Record<string,unknown>;
      try {
        const response=await fetch("https://graph.facebook.com/"+c.version+"/"+c.phoneId+"/messages",{
          method:"POST",headers:{"Authorization":"Bearer "+c.token,"Content-Type":"application/json"},
          body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to:c.phone,type:"template",
            template:{name:c.templates[j.kind],language:{code:c.lang},components:[{type:"body",parameters:j.params.map(v=>({type:"text",text:cleanParameter(String(v))}))}]}}),
          signal:AbortSignal.timeout(9000),
        });
        const data=await response.json().catch(()=>null);
        const id=data?.messages?.[0]?.id;
        if(response.ok && typeof id==="string") {
          patch={status:"accepted",provider_id:id,accepted_at:new Date().toISOString(),last_error:null};
          accepted++;
        } else if(response.status===429 && j.attempts<5) {
          const retry=Math.min(3600,60*2**j.attempts);
          patch={status:"retry",available_at:new Date(Date.now()+retry*1000).toISOString(),last_error:"Provider rate limit"};
        } else if(response.status>=400 && response.status<500) {
          patch={status:"failed",last_error:"WhatsApp rejection HTTP "+response.status+" / code "+String(data?.error?.code||"unknown")};
        } else {
          patch={status:"uncertain",last_error:"Provider acceptance uncertain; verify before retrying"};
        }
      } catch {
        // Timeout or connection loss may mean Meta accepted the message; don't send duplicates.
        patch={status:"uncertain",last_error:"Network response uncertain; verify before retrying"};
      }
      const update=await db.from("sm_automation_jobs").update(patch).eq("id",j.id).eq("status","processing");
      if(update.error)throw Error("Unable to record provider acceptance");
    }
    return Response.json({status:"ok",processed,accepted});
  } catch {
    // Never expose secrets, product information or a user's phone number to callers.
    return Response.json({error:"Automation run failed; check database schema and job queue"},{status:500});
  }
}
export const GET=run;
export const POST=run;
