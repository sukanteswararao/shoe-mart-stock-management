"use client";

import { suggestedSizes, sortedSizes } from "./productDetails";
import { suggestPhotoColour } from "./photoColour";
import { checkGrid } from "./gridOcr";
import { spatialLabelFields } from "./labelSpatial";
import { rectifyPaper, readFocusedFields, paragonLayout, fieldCanvas, identifyLayout } from "./labelVision";
import { normalizeSize, isSize, normalizeArticleKey, normalized } from "./inventory";
import { combineReadings, parseBarcodePayload, parseLabelText, preprocessImageForOcr } from "./labelParser";
import { ItemType, QualityTier, ScannedLabel } from "./types";
import { confirmVisionPrice, reconcileScannedPrice } from "./mrp";
import { reconcileFocusedCells, reconcileJoinedArticleSize, reconcilePrintedModel, reconcileScannedSize } from "./visionLabel";
import { canvasOf, toPhoto } from "./stickerImage";

const BARCODE_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "qr_code",
  "itf",
];

export type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
};

export function createNativeBarcodeDetector(): NativeBarcodeDetector | null {
  if (typeof window === "undefined") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const BD = (window as any).BarcodeDetector;
  if (!BD) return null;
  try {
    return new BD({ formats: BARCODE_FORMATS });
  } catch {
    try {
      return new BD();
    } catch {
      return null;
    }
  }
}

/**
 * Decode a barcode from an uploaded File or Blob (works on iOS Safari & Android Chrome).
 */
export async function decodeBarcodeFromFile(file: File | Blob): Promise<string | null> {
  // 1. Try native BarcodeDetector first (fastest on Android Chrome / Vivo V29)
  const detector = createNativeBarcodeDetector();
  if (detector) {
    try {
      const bitmap = await createImageBitmap(file);
      const results = await detector.detect(bitmap);
      bitmap.close?.();
      if (results.length > 0 && results[0].rawValue) {
        return results[0].rawValue.trim();
      }
    } catch {
      // fall through to ZXing
    }
  }

  // 2. Fallback to @zxing/browser (reliable on iOS Safari)
  try {
    const { BrowserMultiFormatReader } = await import("@zxing/browser");
    const { BarcodeFormat,DecodeHintType } = await import("@zxing/library");
    const reader = new BrowserMultiFormatReader(new Map<import("@zxing/library").DecodeHintType,unknown>([
      [DecodeHintType.TRY_HARDER, true],[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.QR_CODE,BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.UPC_A,BarcodeFormat.UPC_E,BarcodeFormat.ITF]]
    ]));
    const url = URL.createObjectURL(file);
    try {
      const result = await reader.decodeFromImageUrl(url).catch(()=>null);
      return result?.getText()?.trim() || null;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * Run optional server-side Vision AI extraction if GEMINI_API_KEY is configured.
 */
export class MultipleLabelsError extends Error {
  constructor() { super("Multiple stickers detected. Crop or retake a photo of just one sticker."); }
}
async function encodeVisionImage(file:Blob,maxBytes:number,maxDimension=2500) {
  let input=file;
  if(input.size>maxBytes || !["image/jpeg","image/png","image/webp","image/heic","image/heif"].includes(input.type)) {
    const image=await createImageBitmap(file);
    const scale=Math.min(1,maxDimension/Math.max(image.width,image.height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext("2d")?.drawImage(image,0,0,canvas.width,canvas.height);image.close();
    input=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("Image conversion failed")),"image/jpeg",.92));
  }
  const bytes=new Uint8Array(await input.arrayBuffer());
  let binary="";
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {imageBase64:btoa(binary),mimeType:input.type||"image/jpeg"};
}

async function tryAiLabelScan(file: Blob, productPhoto = false, onStatus?: (msg:string)=>void, original?:Blob, focus?:"article-size"|"mrp"|"mrp-label"): Promise<ScannedLabel | null> {
  try {
    const status=await fetch("/api/scan-label",{cache:"no-store",signal:AbortSignal.timeout(4000)}).then(r=>r.ok?r.json():null);
    if(!status?.configured||status.ready===false){if(status)window.dispatchEvent(new CustomEvent("vision-health",{detail:status}));return null;}
    onStatus?.("Gemini Vision is reading the current photo…");
    // Keep the full sticker resolution for the cloud reader, with a size cap
    // for very large phone camera images.
    const wantContext=!!original&&original!==file&&!productPhoto;
    const input=await encodeVisionImage(file,wantContext?5_000_000:7_500_000);
    const context=wantContext?await encodeVisionImage(original!,1_800_000,1600).catch(()=>undefined):undefined;
    const contextual=!!context&&context.imageBase64.length<3_500_000&&input.imageBase64.length+context.imageBase64.length<10_400_000;
    const res=await fetch("/api/scan-label",{
      method:"POST",signal:AbortSignal.timeout(40000),headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...input,productPhoto,focus,...(contextual?{contextBase64:context.imageBase64,contextMimeType:context.mimeType}:{})}),
    });
    if(!res.ok){
      const data=await res.json().catch(()=>({}));
      onStatus?.("Gemini unavailable. Reading locally.");
      window.dispatchEvent(new CustomEvent("vision-health",{detail:{configured:true,ready:false,verified:false,reason:data.reason||"vision-api-error"}}));
      return null;
    }
    const data=await res.json();
    if(data?.multipleLabels&&!productPhoto)throw new MultipleLabelsError();
    if(!data?.available||!data?.parsed){
      onStatus?.("Gemini unavailable. Reading locally.");
      window.dispatchEvent(new CustomEvent("vision-health",{detail:data}));
      return null;
    }
    window.dispatchEvent(new CustomEvent("vision-health",{detail:data}));
    const p=data.parsed;
    return {
      company:p.company,brand:p.company,article:p.article,model:p.model||p.article,
      sizeOptions:Array.isArray(p.sizeOptions)?p.sizeOptions.map(String).map(normalizeSize).filter(isSize):undefined,
      size:normalizeSize(p.size),mrp:p.mrp,mrpText:p.mrpText,sellingPrice:p.mrp,colour:p.colour,
      rawText:p.rawText,source:"ai",
      confidence:p.company&&(p.article||p.model)&&p.colour&&p.size&&p.mrp?"high":"low",
    };
  } catch(error) {
    if(error instanceof MultipleLabelsError)throw error;
    if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("vision-health",{detail:{configured:true,ready:false,verified:false,reason:"vision-unreachable"}}));
    return null;
  }
}

// A single targeted retry for recognized problematic layouts. Only the
// current sticker is used; a different box's model/size can never supply it.
async function focusedVisionRead(file:Blob,ai:ScannedLabel,onStatus?:(msg:string)=>void) {
  const company=normalized(ai.company||"");
  const joined=company==="B4U"&&!!ai.article&&!ai.size&&!!ai.colour&&!!ai.mrp;
  const price=company==="GEL-LITE"&&!!ai.article&&!!ai.size&&(!ai.mrp||ai.mrp<100);
  if(!joined&&!price)return ai;
  try {
    const bitmap=await createImageBitmap(file);
    const scale=Math.min(1,1500/Math.max(bitmap.width,bitmap.height));
    const frame=canvasOf(bitmap.width*scale,bitmap.height*scale);
    frame.getContext("2d")!.drawImage(bitmap,0,0,frame.width,frame.height);bitmap.close();
    const canvas=rectifyPaper(frame);
    if(canvas.width/canvas.height<1.15)return ai;
    onStatus?.(joined?"Checking the separate article and size cells.":"Checking the printed MRP digits.");
    const first=await toPhoto(fieldCanvas(canvas,joined?[.245,.005,.72,.38]:[.27,.38,.74,.65]));
    const second=joined?await toPhoto(fieldCanvas(canvas,[.73,.015,.985,.63])):undefined;
    const focused=await tryAiLabelScan(first,false,undefined,second,joined?"article-size":"mrp");
    return reconcileFocusedCells(ai,focused);
  } catch {return ai;}
}

/**
 * Run on-device Tesseract OCR on a canvas or image/video source.
 */
export async function runOnDeviceOcr(
  source: HTMLVideoElement | HTMLImageElement | File | Blob,
  defaults?: { itemType?: ItemType; qualityTier?: QualityTier; barcode?: string },
  onProgress?: (pct: number) => void
): Promise<ScannedLabel> {
  let visualModel="";
  const canvas = await preprocessImageForOcr(source,image=>{
    visualModel=paragonLayout(image);
    return image;
  });
  const { createWorker, PSM } = await import("tesseract.js");
  let rejectScan!: (reason: unknown) => void;
  const failed = new Promise<never>((_, reject) => { rejectScan = reject; });
  const timer = setTimeout(() => rejectScan(Error("Sticker scan timed out.")), 45000);
  const pending = createWorker("eng", undefined, { errorHandler: rejectScan });
  try {
    const worker = await Promise.race([pending, failed]);
    const readings: ScannedLabel[] = [];
    const texts: string[] = [];
    for (const layout of [PSM.AUTO, PSM.SPARSE_TEXT, PSM.SINGLE_BLOCK]) {
      onProgress?.(readings.length * 33);
      await Promise.race([worker.setParameters({ tessedit_pageseg_mode: layout, user_defined_dpi: "300" }), failed]);
      const result = await Promise.race([worker.recognize(layout===PSM.SINGLE_BLOCK ? rectifyPaper(canvas) : canvas, {}, {blocks:true}), failed]);
      texts.push(result.data.text);
      const parsed=parseLabelText(result.data.text, defaults);
      const spatial=spatialLabelFields(result.data);
      // Spatial readings contain actual printed heading/value neighbours.
      // Use them to restore fields that text reading order separated.
      for(const key of ["article","size","colour","mrp"] as const)if(spatial[key]!==undefined&&!parsed[key])Object.assign(parsed,{[key]:spatial[key]});
      if(parsed.mrp)parsed.sellingPrice=parsed.mrp;
      readings.push(parsed);
      if (readings.length === 2 && readings[0].article && readings[0].size && readings[0].mrp &&
          readings[0].article === readings[1].article && readings[0].size === readings[1].size &&
          readings[0].mrp === readings[1].mrp) break;
    }
    const result = combineReadings(readings);
    const raw=texts.join("\n");
    const grid=await Promise.race([checkGrid(canvas,worker,PSM,result,raw),failed]).catch(()=>result);
    const focused=await Promise.race([readFocusedFields(canvas,worker,PSM,grid,raw,visualModel),failed]).catch(()=>grid);
    focused.confidence=focused.company&&focused.article&&focused.colour&&focused.size&&focused.mrp?"high":"low";
    // QR/barcodes occupy a different part of each label family. The selected
    // label crop alone may be too small for a whole-image decoder.
    const layout=visualModel?"paragon":identifyLayout(raw,focused);
    if(layout==="paragon"||layout==="b4u"||layout==="bata"){
      const {BrowserMultiFormatReader}=await import("@zxing/browser");
      const {BarcodeFormat,DecodeHintType}=await import("@zxing/library");
      const reader=new BrowserMultiFormatReader(new Map<import("@zxing/library").DecodeHintType,unknown>([
        [DecodeHintType.TRY_HARDER,true],[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.QR_CODE,BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,BarcodeFormat.EAN_13]]
      ]));
      const regions: [number,number,number,number][] = layout==="paragon"?[[.34,.49,.695,.76]]:
        layout==="b4u"?canvas.width>canvas.height?[[.70,.62,.99,.87]]:[[.12,.50,.98,.64]]:
        [[.035,.18,.34,.55],[.06,.72,.94,.96]];
      for(const bounds of regions){
        try{
          const code=reader.decodeFromCanvas(fieldCanvas(canvas,bounds,true)).getText()?.trim();
          if(code){focused.barcode=code;break;}
        }catch{/* printed details still available */}
      }
    }
    return focused;
  } finally {
    clearTimeout(timer);
    void pending.then(worker => worker.terminate()).catch(() => {});
  }
}

/** Read the printed fields, even when the sticker also has an ordinary barcode. */
export async function extractProductFromImage(
  file: File | Blob,
  defaults: { itemType: ItemType; qualityTier: QualityTier },
  onStatus?: (msg: string) => void,
  detectedCode?: string,
  originalSticker?: Blob
): Promise<ScannedLabel> {
  onStatus?.("Reading sticker...");
  const barcodePromise = decodeBarcodeFromFile(file);
  // Cloud vision first: a phone doesn't have to run three OCR passes when
  // Gemini has independently read the complete current sticker.
  let ai=await tryAiLabelScan(file,false,onStatus,originalSticker);
  if(ai)ai=await focusedVisionRead(file,ai,onStatus);
  // Very low prices can be correct, but split decimal digits are a known
  // failure mode on worn stickers. Give them an independent OCR reading.
  // Name-only stickers (e.g. Cushion) have no article number to recover.
  // A complete, isolated label need not start an expensive OCR worker just
  // because a printed code is absent; the review form keeps article blank.
  let verifiedPrice:number|undefined;
  let priceRead:ScannedLabel|null=null;
  if(ai){
    onStatus?.("Double-checking the printed MRP digits.");
    priceRead=await tryAiLabelScan(file,false,undefined,undefined,"mrp-label");
    verifiedPrice=confirmVisionPrice(ai.mrp,priceRead?.mrp,ai.mrpText,priceRead?.mrpText);
  }
  const complete=!!(ai?.company&&(ai.article||ai.model)&&ai.colour&&ai.size&&verifiedPrice!==undefined);
  const printed=complete?null:await runOnDeviceOcr(file,defaults,pct=>
    onStatus?.(pct?"Checking size and MRP…":"Reading sticker text locally…")).catch(()=>null);
  ai=reconcileJoinedArticleSize(ai,printed);
  // Prefer a barcode decoded from this label over a distant code.
  const barcode = printed?.barcode || await barcodePromise || detectedCode;
  const encoded = barcode ? parseBarcodePayload(barcode, defaults) : undefined;
  const qr = encoded?.confidence === "high" ? encoded : undefined;
  if (!printed && !ai && !encoded) throw Error("Sticker reader unavailable. Check your connection and try again.");
  const sameIdentity = !ai || !printed ||
    ((!ai.article || !printed.article || normalizeArticleKey(ai.article)===normalizeArticleKey(printed.article)) &&
     (!ai.company || !printed.company || normalized(ai.company)===normalized(printed.company)) &&
     (!ai.colour || !printed.colour || normalized(ai.colour)===normalized(printed.colour)));
  const local = sameIdentity ? printed : null;
  const printedCompany = ai?.company || local?.company;
  const printedArticle = ai?.article || local?.article;
  const printedColour = ai?.colour || local?.colour;
  const conflictingQr = qr && ((printedArticle && qr.article && normalizeArticleKey(printedArticle)!==normalizeArticleKey(qr.article)) ||
    (printedCompany && qr.company && normalized(printedCompany)!==normalized(qr.company)) ||
    (printedColour && qr.colour && normalized(printedColour)!==normalized(qr.colour)));
  const safeQr = conflictingQr ? undefined : qr;
  const company = ai?.company || local?.company || safeQr?.company;
  const article = ai?.article || local?.article || safeQr?.article;
  const size = reconcileScannedSize(ai?.size,local?.size,safeQr?.size);
  // Never silently accept a value when the separate price-only read disagrees.
  // If Gemini is unavailable, use the independent local OCR/barcode evidence.
  const mrp = verifiedPrice!==undefined
    ? (local?.mrp!==undefined&&local.mrp!==verifiedPrice?undefined:verifiedPrice)
    : ai && priceRead && ai.mrp!==undefined && priceRead.mrp!==undefined && ai.mrp!==priceRead.mrp
      ? (local?.mrpSymbolVerified && local.mrp===priceRead.mrp ? local.mrp : undefined)
      : ai ? (local?.mrp!==undefined || safeQr?.mrp!==undefined
        ? reconcileScannedPrice(ai.mrp,local?.mrp,local?.mrpSymbolVerified,safeQr?.mrp) : undefined)
      : reconcileScannedPrice(undefined,local?.mrp,local?.mrpSymbolVerified,safeQr?.mrp);
  const model=reconcilePrintedModel(ai??null,local??null,article) || safeQr?.model;
  return {
    ...defaults, ...local, ...ai, barcode: conflictingQr ? undefined : barcode || undefined,
    company, brand: company, article, size, mrp, model, sizeOptions: ai?.sizeOptions ? sortedSizes([...suggestedSizes,...ai.sizeOptions]) : undefined,
    sellingPrice: mrp,
    colour: ai?.colour || local?.colour || safeQr?.colour,
    source: ai ? "ai" : printed ? "ocr" : "barcode",
    confidence: sameIdentity && (article||model) && size && mrp && company && (safeQr?.colour || ai?.colour || local?.colour) ? "high" : "low",
  };
}


// Product photographs may not have a visible label. Never invent a model or a
// range from a visually similar reference example.
export async function inspectProductPhoto(file: Blob): Promise<ScannedLabel> {
  const vision = await tryAiLabelScan(file, true);
  if (vision && (vision.model || vision.colour || vision.article)) return vision;
  const printed = await runOnDeviceOcr(file, { itemType: "Loose" }).catch(() => null);
  let colour = printed?.colour;
  if (!colour) try {
    const image = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width=80; canvas.height=Math.max(8,Math.round(80*image.height/image.width));
    const ctx=canvas.getContext("2d");
    if(ctx) { ctx.drawImage(image,0,0,canvas.width,canvas.height);
      colour=suggestPhotoColour(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height); }
    image.close();
  } catch { /* leave unknown colour blank */ }
  return {...(printed || {source:"ocr" as const,confidence:"low" as const}),colour};
}
