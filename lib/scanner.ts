"use client";

import { parseBarcodePayload, parseLabelText, preprocessImageForOcr } from "./labelParser";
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
    const reader = new BrowserMultiFormatReader();
    const url = URL.createObjectURL(file);
    try {
      const result = await reader.decodeFromImageUrl(url);
      const text = result?.getText()?.trim();
      return text || null;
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
      model: p.model || undefined,
      article: p.article || undefined,
      size: p.size ? String(p.size) : undefined,
      mrp: p.mrp ? Number(p.mrp) : undefined,
      purchasePrice: p.purchasePrice ? Number(p.purchasePrice) : undefined,
      sellingPrice: p.mrp ? Number(p.mrp) : p.purchasePrice ? Number(p.purchasePrice) : undefined,
      colour: p.colour || undefined,
      category: p.category || "Slippers",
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
  const canvas = await preprocessImageForOcr(source);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", undefined, {
    logger: (m) => {
      if (m.status === "recognizing text" && typeof m.progress === "number") {
        onProgress?.(Math.round(m.progress * 100));
      }
    },
  });

  try {
    const { data } = await worker.recognize(canvas);
    return parseLabelText(data.text || "", defaults);
  } finally {
    await worker.terminate();
  }
}

/**
 * Full extraction pipeline for an uploaded sticker photo or captured camera frame:
 * 1) Try Barcode decode (fast & exact)
 * 2) Try optional Vision AI endpoint (if configured with GEMINI_API_KEY)
 * 3) Run on-device Tesseract OCR on high-contrast preprocessed frame
 * Merges barcode + OCR results so you get the best of both worlds!
 */
export async function extractProductFromImage(
  file: File | Blob,
  defaults: { itemType: ItemType; qualityTier: QualityTier },
  onStatus?: (msg: string) => void,
  detectedCode?: string
): Promise<ScannedLabel> {
  onStatus?.("Checking barcode...");
  const barcode = detectedCode || await decodeBarcodeFromFile(file);
  const barcodeParsed = barcode
    ? parseBarcodePayload(barcode, defaults)
    : null;

  // If barcode was a rich QR JSON / pipe payload with article + size, return immediately!
  if (barcodeParsed?.article && barcodeParsed?.size && barcodeParsed.confidence === "high") {
    return barcodeParsed;
  }

  // Try optional Vision AI if available
  onStatus?.("Reading box label...");
  const aiParsed = await tryAiLabelScan(file);
  if (aiParsed) {
    return {
      ...aiParsed,
      barcode: barcode || undefined,
      itemType: defaults.itemType,
      qualityTier: aiParsed.company ? "Company" : defaults.qualityTier,
    };
  }

  // Fallback to on-device Tesseract OCR
  const ocrParsed = await runOnDeviceOcr(
    file,
    {
      itemType: defaults.itemType,
      qualityTier: defaults.qualityTier,
      barcode: barcode || undefined,
    },
    (pct) => onStatus?.(`Reading label text (${pct}%)...`)
  ).catch(error => {
    if (barcodeParsed) return barcodeParsed;
    throw error;
  });

  // Merge barcode + OCR cleanly
  return {
    ...ocrParsed,
    barcode: barcode || ocrParsed.barcode,
    article: ocrParsed.article || barcodeParsed?.article,
    size: ocrParsed.size || barcodeParsed?.size,
    mrp: ocrParsed.mrp || barcodeParsed?.mrp,
    sellingPrice: ocrParsed.sellingPrice || barcodeParsed?.sellingPrice || ocrParsed.mrp,
    source: barcode && !ocrParsed.article ? "barcode" : "ocr",
    confidence:
      ocrParsed.confidence === "high" || (barcode && ocrParsed.article)
        ? "high"
        : ocrParsed.confidence,
  };
}
