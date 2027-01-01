// Read-only QA: runs the SAME Gemini route used by Scan In. Never writes inventory.
// Run: node tests/vision-photos.mjs [photo-directory] [local-app-url]
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const directory=path.resolve(process.argv[2]||root);
const url=new URL("/api/scan-label",process.argv[3]||"http://127.0.0.1:3191");
if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw Error("Use a local app URL to test these private photos.");
const mime={".jpeg":"image/jpeg",".jpg":"image/jpeg",".png":"image/png",".webp":"image/webp",".heic":"image/heic",".heif":"image/heif"};
const files=(await fs.readdir(directory,{withFileTypes:true})).filter(f=>f.isFile()&&mime[path.extname(f.name).toLowerCase()]).map(f=>f.name).sort();
console.log(`${files.length} photo(s) found in ${directory}`);
if(!files.length)process.exit(1);
const status=await fetch(url,{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
if(!status.configured){console.error("Gemini API key not configured. Add GEMINI_API_KEY to .env.local, restart Next.js and try again. No photos sent.");process.exit(2);}
console.log(`Using ${status.model}. Photos will be sent to Gemini for recognition; no stock records will be saved.`);

// Manually read, clear stickers in the supplied folder. In group photos these are
// selected checkpoints, not an exhaustive annotation of blurred/hidden labels.
import { checkpoints, fields, compare } from "./vision-checkpoints.mjs";
const results=[];
const output=path.join(root,"sticker-qa-results");await fs.mkdir(output,{recursive:true});
const report=path.join(output,`vision-${new Date().toISOString().replace(/[:.]/g,"-")}.json`);
const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
let stop=false,next=0,write=Promise.resolve();
const transient=new Set(["service-unavailable","vision-api-error","vision-unreachable","invalid-response"]);
function reportSummary(){const checks=results.flatMap(r=>r.checks||[]);const prices=checks.flatMap(c=>c.comparisons.filter(c=>c.field==="mrp"));return {found:files.length,attempted:results.length,read:results.filter(r=>r.status==="read").length,labels:results.reduce((n,r)=>n+(r.labels?.length||0),0),checkedFields:checks.reduce((n,c)=>n+c.total,0),matchedFields:checks.reduce((n,c)=>n+c.matched,0),mrpChecked:prices.length,mrpMatched:prices.filter(p=>p.match).length,mrpBlank:prices.filter(p=>p.actual==null).length,mrpExtraLeadingOne:prices.filter(p=>!p.match&&String(p.actual)==="1"+String(p.expected)).length,model:status.model};}
async function persist(){write=write.then(()=>fs.writeFile(report,JSON.stringify({summary:reportSummary(),results:[...results].sort((a,b)=>a.name.localeCompare(b.name))},null,2)));await write;}
async function runPhoto(name){
  try{
    const bytes=await fs.readFile(path.join(directory,name));
    const payload={imageBase64:bytes.toString("base64"),mimeType:mime[path.extname(name).toLowerCase()],allLabels:true};
    let data;
    for(let attempt=0;attempt<2;attempt++){
      try{const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(70000)});data=await r.json();if(!data.reason)data.reason=`http-${r.status}`;}catch{data={available:false,reason:"vision-unreachable"};}
      if(data.available||!transient.has(data.reason)||attempt===1)break;
      await pause(Math.max(6,Math.min(65,data.retryAfter||6))*1000);
    }
    if(!data.available){
      results.push({name,status:"failed",reason:data.reason||"request-failed",providerStatus:data.providerStatus});
      console.log(`${name}: ${data.reason}${data.providerStatus?` (HTTP ${data.providerStatus})`:''}`);
      // Don't run through the quota if the first error is a credential/model issue.
      if(["key-not-configured","key-format-invalid","key-rejected","quota-limited","model-unavailable","request-rejected"].includes(data.reason))stop=true;
      return;
    }
    const labels=data.labels||[];
    const remaining=[...labels];
    const checks=(checkpoints[name]||[]).map(expected=>{
      const ranked=remaining.map((actual,index)=>({index,...compare(expected,actual)})).sort((a,b)=>b.matched-a.matched);
      if(ranked.length){const {index,...result}=ranked[0];remaining.splice(index,1);return result;}
      return compare(expected,null);
    });
    results.push({name,status:labels.length?"read":"no-labels",model:data.model,labels,missing:labels.map(p=>fields.filter(f=>p[f]===undefined||p[f]===null||p[f]==="")),checks});
    console.log(`${name}: ${labels.length} label(s), ${labels.filter(p=>fields.every(f=>p[f]!=null&&p[f]!=="")).length} complete, ${checks.length} manual checkpoints`);
  }catch(error){results.push({name,status:"failed",reason:error.name||"request-failed"});console.log(`${name}: ${error.name}`);}finally{await persist();}
}
async function worker(){while(!stop&&next<files.length){const name=files[next++];await runPhoto(name);}}
await Promise.all([worker(),worker()]);
const summary=reportSummary();await persist();
console.log(summary);console.log(`Private local report: ${report}`);
if(summary.read!==files.length||summary.matchedFields!==summary.checkedFields)process.exitCode=1;
