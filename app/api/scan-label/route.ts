import { NextRequest, NextResponse } from "next/server";
import { normalizeVisionResponse } from "@/lib/visionLabel";
import { schema, rules } from "@/lib/visionPrompt";

// Verified using the shop's Gemini key: this model responds reliably, while
// newer Flash models timed out in the same environment.
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const modelName = () => process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
const fallbackModel = () => process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.1-flash-lite";
// The local setup helper can safely store unusual copied key formats as
// base64 to avoid dotenv interpreting punctuation. This is encoding, not encryption.
const visionKey = () => process.env.GEMINI_API_KEY?.trim() ||
  (process.env.GEMINI_API_KEY_BASE64 ? Buffer.from(process.env.GEMINI_API_KEY_BASE64, "base64").toString("utf8").trim() : "");
let health: {reason:string;providerStatus?:number;retryAt:number} | undefined;
let verified=false;
let activeModel="";
function failure(reason:string, providerStatus?:number, batch=false) {
  const retryAfter=batch?5:60;
  health={reason,providerStatus,retryAt:Date.now()+retryAfter*1000};
  verified=false;
  return NextResponse.json({available:false,configured:!!visionKey(),ready:false,verified:false,reason,providerStatus,model:modelName(),retryAfter});
}
export function GET() {
  const paused=!!health&&health.retryAt>Date.now();
  return NextResponse.json({configured:!!visionKey(),model:modelName(),activeModel:activeModel||undefined,ready:!!visionKey()&&!paused,verified,reason:paused?health?.reason:undefined}, {headers:{"Cache-Control":"no-store"}});
}

export async function POST(req:NextRequest) {
  const apiKey=visionKey();
  if(!apiKey)return NextResponse.json({available:false,configured:false,ready:false,verified:false,reason:"key-not-configured"});
  if(/[^\x21-\x7e]/.test(apiKey))return failure("key-format-invalid");
  // Allow the app's own same-origin browser calls and local QA scripts.
  const origin=req.headers.get("origin");
  // In development Next may canonicalize 127.0.0.1 to localhost. The actual
  // incoming Host and scheme still need to match the browser's Origin.
  let sameOrigin=!origin||origin===req.nextUrl.origin;
  if(origin&&!sameOrigin)try{const actual=new URL(origin);sameOrigin=actual.host===req.headers.get("host")&&actual.protocol===req.nextUrl.protocol;}catch{/* opaque origin is not allowed */}
  if(!sameOrigin)return NextResponse.json({available:false,reason:"origin-not-allowed"},{status:403});
  if(health&&health.retryAt>Date.now())return NextResponse.json({available:false,configured:true,ready:false,verified:false,reason:health.reason,providerStatus:health.providerStatus,model:modelName(),retryAfter:Math.ceil((health.retryAt-Date.now())/1000)});
  const maxBase64=10_500_000;
  const length=Number(req.headers.get("content-length")||0);
  if(length>maxBase64+4096)return NextResponse.json({available:false,reason:"image-too-large"},{status:413});
  try {
    const body=await req.json() as {imageBase64?:string;mimeType?:string;productPhoto?:boolean;allLabels?:boolean;contextBase64?:string;contextMimeType?:string;focus?:"article-size"|"mrp"|"mrp-label";verify?:boolean};
    const models=[...new Set([modelName(),fallbackModel()])].filter(model=>/^gemini-[a-z0-9.-]+$/i.test(model));
    if(!models.length)return failure("invalid-model");
    // A real, minimal generation request: validates the credential, selected
    // model, quota and network without uploading any stock data or photo.
    if(body.verify===true){
      let reason="vision-unreachable",providerStatus:number|undefined;
      for(const model of models){
        try{
          const res=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{
            method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
            signal:AbortSignal.timeout(14000),body:JSON.stringify({contents:[{parts:[{text:"Reply with the single word OK."}]}],generationConfig:{temperature:0,maxOutputTokens:32}}),cache:"no-store",redirect:"error",
          });
          if(!res.ok){providerStatus=res.status;reason=res.status===401||res.status===403?"key-rejected":res.status===429?"quota-limited":res.status===404?"model-unavailable":res.status===400?"request-rejected":"vision-api-error";if([400,401,403,429].includes(res.status))break;continue;}
          const out=await res.json();
          if(!out?.candidates?.[0]?.content?.parts?.some((p:{text?:string;thought?:boolean})=>!p.thought&&p.text?.trim())){reason="invalid-response";continue;}
          health=undefined;verified=true;activeModel=model;
          return NextResponse.json({available:true,configured:true,ready:true,verified:true,model,activeModel:model});
        }catch{reason="vision-unreachable";providerStatus=undefined;}
      }
      return failure(reason,providerStatus);
    }
    const imageBase64=body.imageBase64;
    const mimeType=body.mimeType||"image/jpeg";
    if(typeof imageBase64!=="string" || !imageBase64 || imageBase64.length>maxBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64) || !["image/jpeg","image/png","image/webp","image/heic","image/heif"].includes(mimeType))
      return NextResponse.json({available:false,reason:"invalid-image"},{status:400});
    const focus=!body.allLabels&&!body.productPhoto&&(body.focus==="article-size"||body.focus==="mrp"||body.focus==="mrp-label")?body.focus:undefined;
    const mode=focus==="article-size"?"FOCUSED READ of two cells on the SAME sticker. The first image is only the ARTICLE cell. The second is only the SIZE cell. Return one label with article from the first and size from the second, null for other fields. Keep the complete article as printed in its cell and do not append any size digits. Read the large shoe size, not the small CM measurement. Do not guess if either cell is clipped.":
      focus==="mrp"||focus==="mrp-label"?"INDEPENDENT PRICE READ: locate the printed MRP heading and its associated price in this current sticker (or close-up). Return only mrp and exact mrpText; other fields null. Separately count every digit following the actual currency symbol. Never use a handwritten rate, date, size, price per unit or another label's price. Read decimal separators only when clearly printed near the baseline. If ambiguous, return null.":
      body.productPhoto?"This is a footwear product photograph. Identify the visible footwear colour, not the background. If no model identifier is visible, a concise descriptive model name is allowed (not a fabricated SKU). Return one product. Never guess MRP, article or size.":
      body.allLabels?"Return every distinct visible footwear sticker with readable product fields. Include partial labels only if at least one field is legible. Never combine stickers.":
      "Read the sticker(s) in the FIRST (selected) image only. If that image shows exactly one sticker, return exactly one label. If the FIRST image contains multiple separate stickers, return separate entries rather than choosing or combining them. Never count any additional stickers shown in the wider context image.";
    const context=typeof body.contextBase64==="string"&&body.contextBase64.length<3_500_000&&/^[A-Za-z0-9+/]+={0,2}$/.test(body.contextBase64)&&["image/jpeg","image/png","image/webp"].includes(body.contextMimeType||"");
    if(focus==="article-size"&&!context)return NextResponse.json({available:false,reason:"missing-size-crop"},{status:400});
    const parts:({text:string}|{inlineData:{mimeType:string;data:string}})[]=[{text:rules+"\n"+mode},{inlineData:{mimeType,data:imageBase64}}];
    if(context&&!body.allLabels&&!body.productPhoto&&focus!=="mrp"&&focus!=="mrp-label")parts.push({text:focus==="article-size"?"Second image: read only the large SIZE digits in this cell, not the centimetre text.":"The first image is the selected sticker. The next image is its wider original photo. ONLY use it to recognize the brand and any separately printed model/series name on that exact same box, if clear. Do not use the logo of a neighbouring box; if uncertain return company and brandText null. Do not return extra stickers or any article code, size, colour or price from the context photo."},{inlineData:{mimeType:body.contextMimeType!,data:body.contextBase64!}});
    let lastReason="vision-unreachable",lastStatus:number|undefined;
    for(const model of models){
      try{
        const res=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{
          method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
          signal:AbortSignal.timeout(body.allLabels?30_000:14_000),
          body:JSON.stringify({contents:[{parts}],generationConfig:{temperature:0,responseMimeType:"application/json",responseJsonSchema:schema}}),cache:"no-store",redirect:"error",
        });
        if(!res.ok){
          lastStatus=res.status;
          lastReason=res.status===401||res.status===403?"key-rejected":res.status===429?"quota-limited":res.status===404?"model-unavailable":res.status===400?"request-rejected":res.status===503?"service-unavailable":"vision-api-error";
          // Only switch models for a temporary failure or unavailable model.
          if([401,403,429,400].includes(res.status))break;
          continue;
        }
        const data=await res.json();
        const raw=(data?.candidates?.[0]?.content?.parts||[]).filter((p:{thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text||"").join("");
        const labels=normalizeVisionResponse(JSON.parse(raw));
        health=undefined;verified=true;activeModel=model;
        return NextResponse.json({available:true,configured:true,ready:true,verified:true,model,activeModel:model,labels,parsed:labels.length===1?labels[0]:null,multipleLabels:labels.length>1});
      }catch(error){lastReason=error instanceof SyntaxError?"invalid-response":"vision-unreachable";lastStatus=undefined;}
    }
    return failure(lastReason,lastStatus,!!body.allLabels);
  }catch(error){
    return failure(error instanceof SyntaxError?"invalid-response":"vision-unreachable");
  }
}
