// Compile the exact application's prompt and normalization OFFLINE. The
// network test process imports only this local bundle and Node built-ins.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const names=["types","inventory","mrp","visionLabel","visionPrompt"];
const modules=[];
for(const name of names){
  const source=await fs.readFile(path.join(root,"lib",name+".ts"),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  // The shared modules are pure local code: reject unexpected external imports.
  for(const [,dep] of js.matchAll(/require\(["']([^"']+)["']\)/g))if(!dep.startsWith("./")||!names.includes(dep.slice(2)))throw Error("Unexpected QA dependency");
  modules.push(`${JSON.stringify(name)}:function(exports,require){\n${js}\n}`);
}
const out=path.join(root,"sticker-qa-results","vision-runtime.cjs");
await fs.mkdir(path.dirname(out),{recursive:true});
await fs.writeFile(out,`// Offline compiled application code. No credentials.\nconst factories={${modules.join(",\n")}};\nconst cache={};function load(name){if(cache[name])return cache[name];if(!Object.hasOwn(factories,name))throw Error('Unexpected import');const ex=cache[name]={};factories[name](ex,dep=>load(dep.replace(/^\\.\\//,'')));return ex;}\nmodule.exports={...load('visionPrompt'),...load('visionLabel')};\n`);
console.log("Offline application prompt and parser prepared.");
