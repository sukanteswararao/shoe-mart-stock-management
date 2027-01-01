// Read-only Google-only QA: no Next.js process, SDK, external telemetry or inventory writes.
// Resume remaining photos using the same schema, prompt and normalization as the app.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { checkpoints, compare, fields } from "./vision-checkpoints.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const modules=new Map();
async function load(name){
  if(modules.has(name))return modules.get(name);
  const source=await fs.readFile(path.join(root,"lib",name+".ts"),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  for(const [,dep] of js.matchAll(/require\("\.\/(.*?)"\)/g))await load(dep);
  const ex={};new Function("exports","require",js)(ex,dep=>modules.get(dep.replace(/^\.\//,"")));modules.set(name,ex);return ex;
}
const {schema,rules}=await load("visionPrompt");
const {normalizeVisionResponse}=await load("visionLabel");
const env=Object.fromEntries((await fs.readFile(path.join(root,".env.local"),"utf8")).split(/\r?\n/).filter(line=>/^GEMINI_[A-Z0-9_]+=/.test(line)).map(line=>{const index=line.indexOf("=");return [line.slice(0,index),line.slice(index+1).trim().replace(/^['"]|['"]$/g,"")];}));
const key=env.GEMINI_API_KEY||Buffer.from(env.GEMINI_API_KEY_BASE64||"","base64").toString("utf8").trim();
if(!key)throw Error("Gemini not configured");
const models=[...new Set([env.GEMINI_MODEL||"gemini-3.5-flash-lite",env.GEMINI_FALLBACK_MODEL||"gemini-3.1-flash-lite"])].filter(m=>/^gemini-[a-z0-9.-]+$/i.test(m));
const output=path.join(root,"sticker-qa-results");
const prior=JSON.parse(await fs.readFile(path.resolve(process.argv[2]),"utf8"));
const rows=prior.results.filter(row=>row.status==="read");
function evaluate(name,labels){const remaining=[...labels];return (checkpoints[name]||[]).map(expected=>{const best=remaining.map((actual,index)=>({index,...compare(expected,actual)})).sort((a,b)=>b.matched-a.matched)[0];if(!best)return compare(expected,null);const {index,...result}=best;remaining.splice(index,1);return result;});}
for(const row of rows)row.checks=evaluate(row.name,row.labels);
const files=(await fs.readdir(root)).filter(n=>/\.jpe?g$/i.test(n)).sort();
const outstanding=files.filter(name=>!rows.some(row=>row.name===name));
const report=path.join(output,`vision-resume-${new Date().toISOString().replace(/[:.]/g,"-")}.json`);
async function persist(){const checks=rows.flatMap(r=>r.checks||[]);const summary={found:files.length,attempted:rows.length,read:rows.filter(r=>r.status==="read").length,labels:rows.reduce((n,r)=>n+(r.labels?.length||0),0),checkedFields:checks.reduce((n,c)=>n+c.total,0),matchedFields:checks.reduce((n,c)=>n+c.matched,0),model:models[0]};await fs.writeFile(report,JSON.stringify({summary,results:rows},null,2));return summary;}
console.log(`Resuming ${outstanding.length} photos; requests only to Google's Gemini API.`);
for(const name of outstanding){
  const bytes=await fs.readFile(path.join(root,name));let reason="unreachable",result;
  for(const model of models){
    try{
      const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-goog-api-key":key},signal:AbortSignal.timeout(35_000),body:JSON.stringify({contents:[{parts:[{text:"Return every distinct visible footwear sticker with readable product fields. Include partial labels only if at least one field is legible. Never combine stickers.\n"+rules},{inlineData:{mimeType:"image/jpeg",data:bytes.toString("base64")}}]}],generationConfig:{temperature:0,responseMimeType:"application/json",responseJsonSchema:schema}})});
      if(!response.ok){reason=`HTTP ${response.status}`;if([400,401,403,429].includes(response.status))break;continue;}
      const data=await response.json();const raw=(data.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join("");const labels=normalizeVisionResponse(JSON.parse(raw));
      result={name,status:labels.length?"read":"no-labels",source:"direct-google",model,labels,missing:labels.map(p=>fields.filter(f=>p[f]==null||p[f]==="")),checks:evaluate(name,labels)};break;
    }catch(error){reason=error.name;}
  }
  rows.push(result||{name,status:"failed",reason});await persist();console.log(`${name}: ${result?`${result.labels.length} labels`:reason}`);
  if(!result&&["HTTP 400","HTTP 401","HTTP 403","HTTP 429"].includes(reason))break;
}
console.log(await persist());console.log(report);

