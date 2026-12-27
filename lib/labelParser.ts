import { normalizeSize } from "./inventory";
import { ItemType, QualityTier, ScannedLabel } from "./types";

const KNOWN_BRANDS: Array<{ name: string; aliases: string[]; tier: QualityTier }> = [
  { name: "Paragon", aliases: ["PARAGON", "PAR-", "PAR "], tier: "Company" },
  { name: "Bata", aliases: ["BATA", "COMFIT", "NORTH STAR", "WEINBRENNER", "POWER"], tier: "Company" },
  { name: "Campus", aliases: ["CAMPUS", "CMP-"], tier: "Company" },
  { name: "Walkaroo", aliases: ["WALKAROO", "WLK-", "WALKARO"], tier: "Company" },
  { name: "Relaxo", aliases: ["RELAXO", "FLITE", "SPARX", "BAHAMAS", "SCHOOLMATE"], tier: "Company" },
  { name: "VKC", aliases: ["VKC", "PRIDE", "DEBONGO", "GOODSPOT"], tier: "Company" },
  { name: "Liberty", aliases: ["LIBERTY", "FORCE 10", "GLIDERS", "SENORITA"], tier: "Company" },
  { name: "Action", aliases: ["ACTION"], tier: "Company" },
  { name: "Lakhani", aliases: ["LAKHANI"], tier: "Company" },
  { name: "Khadims", aliases: ["KHADIM", "KHADIMS", "CLEO"], tier: "Company" },
  { name: "Adidas", aliases: ["ADIDAS"], tier: "Company" },
  { name: "Nike", aliases: ["NIKE"], tier: "Company" },
  { name: "Puma", aliases: ["PUMA"], tier: "Company" },
  { name: "Skechers", aliases: ["SKECHERS"], tier: "Company" },
  { name: "Woodland", aliases: ["WOODLAND"], tier: "Company" },
  { name: "Red Tape", aliases: ["RED TAPE", "REDTAPE"], tier: "Company" },
  { name: "Crocs", aliases: ["CROCS"], tier: "Company" },
  { name: "Aqualite", aliases: ["AQUALITE"], tier: "Company" },
  { name: "Asian", aliases: ["ASIAN"], tier: "Company" },
  { name: "Abros", aliases: ["ABROS"], tier: "Company" },
];

const KNOWN_COLOURS = [
  "BLACK",
  "BLK",
  "BROWN",
  "BRN",
  "TAN",
  "NAVY",
  "BLUE",
  "BLU",
  "GREY",
  "GRAY",
  "WHITE",
  "WHT",
  "RED",
  "MAROON",
  "OLIVE",
  "GREEN",
  "GRN",
  "BEIGE",
  "PINK",
  "PURPLE",
  "YELLOW",
  "ORANGE",
  "PEACH",
  "CREAM",
  "COFFEE",
  "MEHANDI",
  "GOLD",
  "SILVER",
];

const COLOUR_MAP: Record<string, string> = {
  BLK: "Black",
  BRN: "Brown",
  BLU: "Blue",
  WHT: "White",
  GRN: "Green",
  GRAY: "Grey",
};

function titleCase(str: string): string {
  return str
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Parse raw OCR text printed on Indian footwear box stickers or loose-item covers.
 */
export function parseLabelText(
  rawText: string,
  defaults?: { itemType?: ItemType; qualityTier?: QualityTier; barcode?: string }
): ScannedLabel {
  // Exclude factory and address blocks, including wrapped continuations, but
  // retain the product fields when a label places them after the address.
  const field = /\b(?:BRAND|COMPANY|ART(?:ICLE)?|MODEL|STYLE|S[I1]ZE|SZ|UK|COLOU?R|CLR|M[. ]*R[. ]*P|MAXIMUM RETAIL PRICE)\b/i;
  const metadata = /\b(?:MANUFACTURED|MANUFACTURER|MARKETED|FACTORY|REGD|OFFICE|CUSTOMER CARE|ADDRESS|PACKED BY|MFG|MFD|MADE IN|PINCODE|GSTIN|TALUK|DISTRICT|ROAD|INDUSTRIAL|EMAIL|PHONE|PLOT NO)\b/i;
  let inAddress = false;
  const text = (rawText || "").split(/\r?\n/).map(line=>{
    const start = line.search(metadata);
    const prefix = start >= 0 ? line.slice(0,start).trim() : line;
    if (start >= 0) {
      const rest = line.slice(start);
      const after = rest.search(/\b(?:ART(?:ICLE)?\s*(?:NO|#|:)|SIZE\s*(?:UK|:|\d)|COLOU?R\s*:|M[. ]*R[. ]*P)\b/i);
      if (after >= 0) {
        inAddress = false;
        return (field.test(prefix) ? prefix + " " : "") + rest.slice(after);
      }
      inAddress = true;
      return field.test(prefix) ? prefix : "";
    }
    if (field.test(line)) inAddress = false;
    return inAddress ? "" : line;
  }).join("\n").trim();
  // OCR often separates boxed values from their headings with blank lines.
  const upper = text.toUpperCase().replace(/\n\s*\n/g, "\n").replace(/[ \t]+/g, " ");
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Detect Brand / Company
  let company = "";
  let qualityTier: QualityTier = defaults?.qualityTier || "Normal";
  for (const brand of KNOWN_BRANDS) {
    if (brand.aliases.some((alias) => upper.includes(alias))) {
      company = brand.name;
      qualityTier = "Company";
      break;
    }
  }

  // Prefer named fields over bare numbers, dates, batch codes and EANs.
  const printedBrand = upper.match(/\b(?:BRAND|COMPANY)(?: NAME)?[. :\-]+([A-Z][A-Z &]{1,26}?)(?=\s+(?:ART|SIZE|MODEL|COLO|MRP)|[^A-Z &]|$)/)?.[1];
  if (printedBrand) company = titleCase(printedBrand.trim());

  if (!company && lines[0] && /^[a-z][a-z &-]{2,23}$/i.test(lines[0]) &&
      !field.test(lines[0]) && !/FOOTWEAR|QTY|PAIR|SLIPPER|SHOE|SANDAL|TAX|PRODUCT|INDIA/i.test(lines[0]) &&
      !KNOWN_COLOURS.includes(lines[0].toUpperCase())) company = titleCase(lines[0]);

  let article = "";
  const articlePatterns = [
    /\bART(?:[I1]CLE)?[. :#-]*(?:N[O0]\.?|NUMBER|CODE|ID)?[. :#=\-]*\n? *([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/,
    /\b(?:STYLE|MODEL|ITEM|PRODUCT|DESIGN|SKU|CAT)\b[.\s:#-]*(?:N[O0]\.?|NUMBER|CODE|ID)?[. :#=\-]*\n?[ ]*([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/,
    /\bCODE[. :#=\-]+([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/,
    /\b([A-Z]{2,5}-\d{2,6}[A-Z]?)\b/,
    /\b((?:PAR|WLK|BAT|CMP|SPX|FLT|VKC|RLX|LIB|ACT)\d{2,7}[A-Z]?)\b/,
  ];
  for (const pattern of articlePatterns) {
    const candidate = upper.match(pattern)?.[1];
    if (!candidate || candidate.length > 20 || !/\d/.test(candidate) || /^\d{12,14}$/.test(candidate)) continue;
    article = candidate;
    break;
  }

  let size = "";
  for (const pattern of [
    /\b(?:S[I1]ZE|SZ)(?=\b|\d)[ .:#()=\-]*(?:NO[. :]*)?(?:(?:UK|IND(?:IA)?)(?:\s*\/\s*(?:UK|IND(?:IA)?))?)?[ .:#()=\-]*\n? *(M[1-5]|K(?:[5-9]|1[0-3])|[0O]?[1-9]|1[0-4]|S)\b(?![.,]\d)/,
    /\b(?:UK|IND(?:IA)?)\b[ .:#()=\-]*([0O]?[1-9]|1[0-4])\b(?![.,]\d)/,
    /\b(M[1-5]|K(?:[5-9]|1[0-3]))\b/,
  ]) {
    const token = upper.match(pattern)?.[1];
    if (token) {
      size = normalizeSize(token.replace(/^O/, "0").replace(/^S$/, "5"));
      break;
    }
  }

  // Restrict the price to the printed MRP field. Never substitute a date,
  // discount, wholesale price or an unrelated currency amount.
  const priceTag = /\b(?:M[. ]*R[. ]*P|MAX(?:IMUM)?[. ]+RETAIL +PRICE)(?=\b|\d)/;
  const currency = /(?:\u20b9|\bRS\.?|\bINR)\s*/;
  function amount(value: string) {
    const cleaned = value.replace(/^[ .:=\-]*(?:\([^)\n]{1,38}\))?[ .:=\-]*\n? */,"")
      .replace(/^(?:\u20b9|RS\.?|INR|[?])/,"").replace(/^[ .:=\-]*\n? */,"");
    const match = cleaned.match(/^(\d{1,2}, *\d{3}|\d(?: *\d){1,4})(?: *\. *([0-9O]{1,2}))?(?![A-Z0-9]| *[.,/] *\d| *%| *\d)/);
    if (!match) return;
    const valueInRs = Number(match[1].replace(/[ ,]/g, "") + "." + (match[2] || "00").replace(/O/g,"0"));
    if (valueInRs > 0) return valueInRs;
  }
  const tagged = upper.split(priceTag);
  let mrp = tagged.length > 1 ? amount(tagged[1]) : undefined;
  if (tagged.length === 1) {
    const prices = lines.map(l => l.toUpperCase()).filter(l => currency.test(l) &&
      !/\b(?:WSP|COST|NET|RATE|PURCHASE|DISCOUNT|OFF|SAVE|SELLING|OFFER|SALE|SP)\b/.test(l));
    if (prices.length === 1) mrp = amount(prices[0].slice(prices[0].search(currency)));
  }
  // 5. Detect Colour
  const namedColour = upper.match(/\b(?:COLOU?R|CLR)[. :#=\-]*\n? *([A-Z]{3,14})\b/)?.[1];
  let colour = namedColour && !/^(SIZE|MRP|ART|ARTICLE|PACKED|MODEL|PRICE)$/.test(namedColour)
    ? COLOUR_MAP[namedColour] || titleCase(namedColour) : "";
  for (const col of KNOWN_COLOURS) {
    const regex = new RegExp(`\\b${col}\\b`, "i");
    if (!colour && regex.test(upper)) {
      colour = COLOUR_MAP[col] || titleCase(col);
      break;
    }
  }

  const hits = [company, article, size, mrp].filter(Boolean).length;
  const confidence: ScannedLabel["confidence"] =
    article && size && mrp ? "high" : hits >= 2 ? "medium" : "low";

  return {
    barcode: defaults?.barcode,
    company: company || undefined,
    brand: company || undefined,
    article: article || undefined,
    size: size || undefined,
    mrp,
    sellingPrice: mrp,
    colour: colour || undefined,
    itemType: defaults?.itemType || "Box",
    qualityTier: company ? "Company" : qualityTier,
    rawText: text,
    source: "ocr",
    confidence,
  };
}

// Two page layouts may split a digit or attach a date to the price.
// Resolve differences by agreement, leaving ties for manual review.
export function combineReadings(readings: ScannedLabel[]): ScannedLabel {
  function agree<T extends string | number>(values: (T | undefined)[]) {
    const counts = new Map<T, number>();
    for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
    const [best, next] = [...counts].sort((a,b) => b[1] - a[1]);
    return best && best[1] !== next?.[1] ? best[0] : undefined;
  }
  const company = agree(readings.map(r => r.company));
  const article = agree(readings.map(r => r.article));
  const size = agree(readings.map(r => r.size));
  const colour = agree(readings.map(r => r.colour));
  const price = agree(readings.map(r => r.mrp));
  const mrp = price && (price >= 100 || readings.filter(r => r.mrp === price).length >= 2) ? price : undefined;
  const best = readings.slice().sort((a,b) => score(b) - score(a))[0];
  function score(r: ScannedLabel) {
    return [r.article && r.article === article, r.size && r.size === size, r.mrp && r.mrp === mrp, r.company, r.colour].filter(Boolean).length;
  }
  return { ...best, article, size, colour, company, brand: company, mrp, sellingPrice: mrp,
    confidence: article && size && mrp ? "high" : "low" };
}

/**
 * Parse a standalone barcode string (EAN-13, Code128, QR JSON, or custom shop label).
 * Supports QR payloads like `{"article":"PAR-01","size":"7","mrp":499}` or pipe/slash codes like `PAR-01|7|499`.
 */
export function parseBarcodePayload(
  rawCode: string,
  defaults?: { itemType?: ItemType; qualityTier?: QualityTier }
): ScannedLabel {
  const code = (rawCode || "").trim();

  // JSON QR code support
  if (code.startsWith("{") && code.endsWith("}")) {
    try {
      const parsed = JSON.parse(code);
      return {
        barcode: code,
        company: String(parsed.company || parsed.brand || ""),
        brand: String(parsed.brand || parsed.company || ""),
        model: String(parsed.model || parsed.name || ""),
        article: String(parsed.article || parsed.art || ""),
        size: normalizeSize(String(parsed.size || "")),
        mrp: parsed.mrp ? Number(parsed.mrp) : undefined,
        sellingPrice: parsed.sellingPrice || parsed.price || parsed.mrp ? Number(parsed.sellingPrice || parsed.price || parsed.mrp) : undefined,
        purchasePrice: Number(parsed.purchasePrice) || undefined,
        colour: String(parsed.colour || parsed.color || ""),
        itemType: parsed.itemType || defaults?.itemType || "Box",
        qualityTier: parsed.qualityTier || defaults?.qualityTier || "Company",
        source: "barcode",
        confidence: "high",
      };
    } catch {
      // fall through
    }
  }

  // Delimited label e.g. PAR-01|7|499
  if (code.includes("|")) {
    const parts = code.split("|").map((s) => s.trim());
    return {
      barcode: code,
      article: parts[0] || undefined,
      colour: parts[3] || undefined,
      company: parts[4] || undefined,
      size: normalizeSize(parts[1] || ""),
      mrp: parts[2] ? Number(parts[2]) : undefined,
      sellingPrice: parts[2] ? Number(parts[2]) : undefined,
      itemType: defaults?.itemType || "Box",
      qualityTier: defaults?.qualityTier || "Company",
      source: "barcode",
      confidence: parts[0] ? "high" : "medium",
    };
  }

  // Standard alphanumeric Code128/Code39 or numeric EAN-13/UPC
  const isPureDigits = /^\d{8,14}$/.test(code);
  const articleGuess = isPureDigits ? undefined : code.toUpperCase();

  return {
    barcode: code,
    article: articleGuess,
    itemType: defaults?.itemType || "Box",
    qualityTier: defaults?.qualityTier || "Company",
    source: "barcode",
    confidence: isPureDigits ? "low" : "medium",
  };
}

/**
 * Preprocess an image/video frame into a high-contrast grayscale canvas for sharper OCR on glossy shoe boxes.
 */
export async function preprocessImageForOcr(
  source: HTMLVideoElement | HTMLImageElement | File | Blob
): Promise<HTMLCanvasElement> {
  let width = 0;
  let height = 0;
  let drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

  if (source instanceof HTMLVideoElement) {
    width = source.videoWidth || 1280;
    height = source.videoHeight || 720;
    drawFn = (ctx, w, h) => ctx.drawImage(source, 0, 0, w, h);
  } else if (source instanceof HTMLImageElement) {
    width = source.naturalWidth || source.width;
    height = source.naturalHeight || source.height;
    drawFn = (ctx, w, h) => ctx.drawImage(source, 0, 0, w, h);
  } else {
    const bitmap = await createImageBitmap(source);
    width = bitmap.width;
    height = bitmap.height;
    drawFn = (ctx, w, h) => {
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close?.();
    };
  }

  const scale = Math.min(2, Math.max(1150, Math.min(2048, Math.max(width,height))) / Math.max(width,height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  drawFn(ctx, targetW, targetH);

  // Subtle grayscale + contrast boost for printed labels
  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const d = imgData.data;
  const contrast = 1.35;
  const intercept = 128 * (1 - contrast);

  for (let i = 0; i < d.length; i += 4) {
    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const adj = Math.max(0, Math.min(255, gray * contrast + intercept));
    d[i] = adj;
    d[i + 1] = adj;
    d[i + 2] = adj;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Play crisp audio feedback (Web Audio API) + haptic vibration for mobile counter scanning.
 * Safe on both iOS Safari and Android Chrome (Vivo V29).
 */
export function playScanFeedback(kind: "in" | "out" | "error") {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      if (kind === "error") navigator.vibrate([80, 40, 80]);
      else navigator.vibrate(kind === "in" ? 45 : 70);
    }
  } catch {
    // ignore vibrate blocks
  }

  try {
    if (typeof window === "undefined") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === "in") {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1180, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } else if (kind === "out") {
      osc.frequency.setValueAtTime(640, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } else {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    }

    setTimeout(() => ctx.close?.(), 350);
  } catch {
    // ignore audio autoplay restrictions
  }
}
