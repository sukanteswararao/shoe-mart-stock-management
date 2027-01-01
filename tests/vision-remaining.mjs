// Google-only, resumable, read-only sticker QA. No SDK, Next process, or
// telemetry dependencies. Run after prepare-vision-qa.mjs. Never writes stock.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { checkpoints, compare, fields } from "./vision-checkpoints.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const output=path.join(root,"sticker-qa-results");
const require=createRequire(import.meta.url);
const {schema,rules,normalizeVisionResponse}=require(path.join(output,"vision-runtime.cjs"));
const report=path.join(output,"vision-remaining-2027-01-01.json");
const seed=path.join(output,"vision-2027-01-01T10-00-14-088Z.json");
const resumePath=await fs.access(report).then(()=>report).catch(()=>seed);
const priorPath=path.resolve(root,process.argv.slice(2).find(arg=>!arg.startsWith("--"))||resumePath);
const prior=JSON.parse(await fs.readFile(priorPath,"utf8"));
const rows=prior.results.filter(r=>r.status==="read");
// Previously observed through the actual 390x844 mobile browser upload in the
// latest QA run. Mark the source explicitly; do not resend its image.
const mobile="WhatsApp Image 2026-12-28 at 5.19.06 PM.jpeg";
if(!rows.some(r=>r.name===mobile))rows.push({name:mobile,status:"read",source:"previous-mobile-ui",model:"gemini-3.5-flash-lite",labels:[{company:"Indus",article:"6920",model:"6920",colour:"BR",size:"8",mrp:239}]});
function evaluate(name,labels){const remaining=[...labels];return (checkpoints[name]||[]).map(expected=>{const best=remaining.map((actual,index)=>({index,...compare(expected,actual)})).sort((a,b)=>b.matched-a.matched)[0];if(!best)return compare(expected,null);const {index,...result}=best;remaining.splice(index,1);return result;});}
for(const row of rows)row.checks=evaluate(row.name,row.labels);
const files=(await fs.readdir(root)).filter(n=>/\.jpe?g$/i.test(n)).sort();
const outstanding=files.filter(n=>!rows.some(row=>row.name===n));
const host="https://generativelanguage.googleapis.com";
function summarize(){const checks=rows.flatMap(r=>r.checks||[]);const comparisons=checks.flatMap(c=>c.comparisons);const perField=Object.fromEntries(fields.map(f=>{const c=comparisons.filter(x=>x.field===f);return [f,{checked:c.length,matched:c.filter(x=>x.match).length,blank:c.filter(x=>x.actual==null).length}];}));return {found:files.length,read:rows.filter(r=>r.status==="read").length,attempted:rows.length,labels:rows.reduce((n,r)=>n+(r.labels?.length||0),0),checkedFields:comparisons.length,matchedFields:comparisons.filter(x=>x.match).length,perField,mrpExtraLeadingOne:comparisons.filter(x=>x.field==="mrp"&&!x.match&&String(x.actual)==="1"+String(x.expected)).length};}
async function persist(){const summary=summarize();await fs.writeFile(report,JSON.stringify({summary,results:rows},null,2));return summary;}
console.log(`Prepared ${outstanding.length} outstanding photo(s). Destination: ${host}; redirects: disallowed; no external SDKs.`);
if(process.argv.includes("--dry-run")){console.log(outstanding.join("\n"));process.exit(0);}
const env=Object.fromEntries((await fs.readFile(path.join(root,".env.local"),"utf8")).split(/\r?\n/).filter(line=>/^\s*GEMINI_[A-Z0-9_]+=/.test(line)).map(line=>{const i=line.indexOf("=");return [line.slice(0,i).trim(),line.slice(i+1).trim().replace(/^['"]|['"]$/g,"")];}));
const key=env.GEMINI_API_KEY||Buffer.from(env.GEMINI_API_KEY_BASE64||"","base64").toString("utf8").trim();
if(!key||/[^\x21-\x7e]/.test(key))throw Error("Gemini credential missing or malformed");
const models=[...new Set([env.GEMINI_MODEL||"gemini-3.5-flash-lite",env.GEMINI_FALLBACK_MODEL||"gemini-3.1-flash-lite"])].filter(m=>/^gemini-[a-z0-9.-]+$/i.test(m));
if(!models.length)throw Error("Invalid Gemini model");
let index=0,stop=false;
async function run(name){
  const image=(await fs.readFile(path.join(root,name))).toString("base64");
  let reason="unreachable",result;
  for(const model of models){
    try{
      // Keep the managed proxy and security controls in place. All requests
      // have a fixed HTTPS hostname and will not follow an HTTP redirect.
      const url=new URL(`/v1beta/models/${model}:generateContent`,host);
      if(url.origin!==host)throw Error("Unapproved destination");
      const response=await fetch(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-goog-api-key":key},signal:AbortSignal.timeout(35_000),body:JSON.stringify({contents:[{parts:[{text:"Return every distinct visible footwear sticker with readable product fields. Include partial labels only if at least one field is legible. Never combine stickers.\n"+rules},{inlineData:{mimeType:"image/jpeg",data:image}}]}],generationConfig:{temperature:0,responseMimeType:"application/json",responseJsonSchema:schema}})});
      if(!response.ok){reason=`HTTP ${response.status}`;if([400,401,403,429].includes(response.status))break;continue;}
      const data=await response.json();const raw=(data.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join("");const labels=normalizeVisionResponse(JSON.parse(raw));
      result={name,status:labels.length?"read":"no-labels",source:"google-only-retest",model,labels,missing:labels.map(p=>fields.filter(f=>p[f]==null||p[f]==="")),checks:evaluate(name,labels)};break;
    }catch(error){reason=error.name;}
  }
  rows.push(result||{name,status:"failed",reason});await persist();
  console.log(`${name}: ${result?`${result.labels.length} labels, ${result.checks.reduce((n,c)=>n+c.matched,0)}/${result.checks.reduce((n,c)=>n+c.total,0)} fields`:reason}`);
  if(!result&&["HTTP 400","HTTP 401","HTTP 403","HTTP 429"].includes(reason))stop=true;
}
// One worker prevents simultaneous API calls and writes each photo's result
// immediately, so a stopped connection can resume without losing results.
while(!stop&&index<outstanding.length)await run(outstanding[index++]);
console.log(await persist());console.log(`Local report: ${report}`);
