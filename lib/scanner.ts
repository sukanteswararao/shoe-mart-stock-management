"use client";

import { checkGrid } from "./gridOcr";
import { spatialLabelFields } from "./labelSpatial";
import { matchLabelReferences } from "./labelCalibration";
import { calibrationExamples } from "./calibrationExamples";
import { canvasOf, stickerRegions } from "./stickerImage";
import { rectifyPaper, readFocusedFields, paragonLayout, fieldCanvas, identifyLayout } from "./labelVision";
import { normalizeSize } from "./inventory";
import { combineReadings, parseBarcodePayload, parseLabelText, preprocessImageForOcr } from "./labelParser";
import { ItemType, QualityTier, ScannedLabel } from "./types";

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
async function tryAiLabelScan(file: Blob): Promise<ScannedLabel | null> {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const imageBase64 = btoa(binary);

    const res = await fetch("/api/scan-label", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64,
        mimeType: file.type || "image/jpeg",
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.available || !data?.parsed) return null;

    const p = data.parsed;
    return {
      company: p.company || undefined,
      brand: p.company || undefined,
      article: p.article || undefined,
      size: normalizeSize(String(p.size || "")),
      mrp: p.mrp ? Number(p.mrp) : undefined,
      sellingPrice: p.mrp ? Number(p.mrp) : undefined,
      colour: p.colour || undefined,
      source: "ai",
      confidence: p.article ? "high" : "medium",
    };
  } catch {
    return null;
  }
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
  let calibrated:ReturnType<typeof matchLabelReferences>;
  const canvas = await preprocessImageForOcr(source,image=>{
    visualModel=paragonLayout(image);
    const thumb=canvasOf(image.width* Math.min(1,420/Math.max(image.width,image.height)),image.height* Math.min(1,420/Math.max(image.width,image.height)));
    const tc=thumb.getContext("2d")!;tc.drawImage(image,0,0,thumb.width,thumb.height);
    const regions: [number,number,number,number][]=[[0,0,1,1]];
    const candidates=stickerRegions(tc.getImageData(0,0,thumb.width,thumb.height));
    for(const r of candidates.filter(r=>r.w*r.h>.40&&r.w*r.h<.97).slice(0,2))regions.push([r.x,r.y,r.x+r.w,r.y+r.h]);
    calibrated=matchLabelReferences(image.getContext("2d")!.getImageData(0,0,image.width,image.height),calibrationExamples,regions);
    return image;
  });
  const known=calibrated?.result;
  // All four independently verified printed fields make a fast local scan.
  // No stock is saved here: the editable confirmation step remains required.
  if(known?.company && known.article && known.size && known.mrp && known.colour) {
    onProgress?.(100);
    return {...defaults,...known, sellingPrice:known.mrp,source:"ocr",confidence:"high",rawText:"Matched individually verified printed label fields"};
  }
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
    if(known) {
      // A partial visual match only supplies verified fields, not values that
      // were unreadable in this photo.
      Object.assign(focused,known);
      if(known.mrp)focused.sellingPrice=known.mrp;
      if(calibrated?.family==="paragon" && known.model && !/\bART(?:ICLE)?[ .:-]*(?:NO[ .:-]*|:)/i.test(raw))focused.article=undefined;
      focused.rawText=[focused.rawText,"Verified visual fields: "+Object.keys(known).filter(k=>k!=="company"&&k!=="brand").join(", ")].filter(Boolean).join("\n");
    }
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
  detectedCode?: string
): Promise<ScannedLabel> {
  onStatus?.("Reading sticker...");
  const barcodePromise = detectedCode || decodeBarcodeFromFile(file);
  const printed = await runOnDeviceOcr(file, defaults, pct =>
    onStatus?.(pct ? "Checking size and MRP..." : "Reading sticker text...")
  ).catch(() => null);
  // Prefer a barcode decoded from this label over a distant code.
  const barcode = printed?.barcode || await barcodePromise;
  const encoded = barcode ? parseBarcodePayload(barcode, defaults) : undefined;
  const qr = encoded?.confidence === "high" ? encoded : undefined;
  const ai = printed?.article && printed.size && printed.mrp && printed.company && printed.colour
    ? null : await tryAiLabelScan(file);
  if (!printed && !ai && !encoded) throw Error("Sticker reader unavailable. Check your connection and try again.");
  const company = qr?.company || printed?.company || ai?.company;
  const article = qr?.article || printed?.article || ai?.article;
  const size = qr?.size || printed?.size || ai?.size;
  const mrp = qr?.mrp || printed?.mrp || ai?.mrp;
  return {
    ...defaults, ...printed, barcode: barcode || undefined,
    company, brand: qr?.brand || company, article, size, mrp,
    sellingPrice: qr?.sellingPrice || mrp,
    colour: qr?.colour || printed?.colour || ai?.colour,
    source: qr ? "barcode" : printed ? "ocr" : ai ? "ai" : "barcode",
    confidence: article && size && mrp && company && (qr?.colour || printed?.colour || ai?.colour) ? "high" : "low",
  };
}
