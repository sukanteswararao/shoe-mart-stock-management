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
  const text = (rawText || "").replace(/\r/g, "\n").trim();
  const upper = text.toUpperCase();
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

  // 2. Detect Article / Model / Style Number
  let article = "";
  const articlePatterns = [
    /(?:ARTICLE|ART\.?|STYLE|MODEL|ITEM\s*CODE|CODE)\s*(?:NO\.?\s*[:#-]?|#|:|-|\s)\s*([A-Z0-9][A-Z0-9\-/]{1,16})/i,
    /\b([A-Z]{2,4}[-][0-9]{2,5}[A-Z]?)\b/,
    /\b((?:PAR|WLK|BAT|CMP|SPX|FLT|VKC|RLX|LIB|ACT)[A-Z0-9\-]{1,10})\b/i,
  ];
  for (const regex of articlePatterns) {
    const match = text.match(regex);
    if (match && match[1]) {
      article = match[1].toUpperCase().replace(/[^A-Z0-9\-/]/g, "");
      if (article.length >= 2 && article !== company.toUpperCase() && !/^(MRP|SIZE|RS|IND|QTY|DATE|MFD|PKD)$/i.test(article)) {
        break;
      }
      article = "";
    }
  }

  // 3. Detect Size
  let size = "";
  const sizePatterns = [
    /(?:SIZE|SZ)\s*(?:NO\.?|#|:|-|\s)\s*(?:(?:UK|IND)\s*)?0?(M[1-5]|K(?:[5-9]|1[0-3])|1[0-4]|[5-9])\b/i,
    /\b(?:UK|IND|INDIA)\s*[:.\-\s]?\s*0?(1[0-4]|[5-9])\b/i,
    /\b(M[1-5]|K(?:[5-9]|1[0-3]))\b/i,
  ];
  for (const regex of sizePatterns) {
    const match = upper.match(regex);
    if (match && match[1]) {
      size = normalizeSize(match[1]);
      break;
    }
  }

  // 4. Detect MRP & Rate
  let mrp: number | undefined;
  let purchasePrice: number | undefined;

  const mrpMatch = upper.match(
    /(?:M\.?\s*R\.?\s*P\.?|MAX\.?\s*RETAIL\s*PRICE)\s*(?:RS\.?|INR|₹|:|-|\s)*([1-9][0-9]{1,4}(?:\.[0-9]{1,2})?)/i
  );
  if (mrpMatch && mrpMatch[1]) {
    mrp = Number(mrpMatch[1]);
  } else {
    const rupeeMatch = text.match(/[₹]\s*([1-9][0-9]{1,4}(?:\.[0-9]{1,2})?)/);
    if (rupeeMatch && rupeeMatch[1]) {
      mrp = Number(rupeeMatch[1]);
    } else {
      const rsMatch = upper.match(/\bRS\.?\s*([1-9][0-9]{1,4})(?:\s*\/-)?/);
      if (rsMatch && rsMatch[1]) {
        mrp = Number(rsMatch[1]);
      }
    }
  }

  const rateMatch = upper.match(
    /(?:PURCHASE\s*(?:RATE|PRICE)|NET\s*RATE|COST|W\.?S\.?P\.?)\s*(?:RS\.?|INR|₹|:|-|\s)*([1-9][0-9]{1,4}(?:\.[0-9]{1,2})?)/i
  );
  if (rateMatch && rateMatch[1]) {
    purchasePrice = Number(rateMatch[1]);
    if (!mrp && defaults?.itemType === "Loose") {
      mrp = purchasePrice;
    }
  }

  // 5. Detect Colour
  let colour = "";
  for (const col of KNOWN_COLOURS) {
    const regex = new RegExp(`\\b${col}\\b`, "i");
    if (regex.test(upper)) {
      colour = COLOUR_MAP[col] || titleCase(col);
      break;
    }
  }

  // 6. Detect Category
  let category = "Slippers";
  if (/\b(SHOE|SHOES|RUNNER|RUNNING|SNEAKER|SPORTS|FORMAL)\b/i.test(upper)) {
    category = "Shoes";
  } else if (/\b(LOAFER|SLIP[\s-]*ON|MOCASSIN|MOCCASIN)\b/i.test(upper)) {
    category = "Loafers";
  } else if (/\b(SANDAL|STRAP|FLOATER)\b/i.test(upper)) {
    category = "Sandals";
  } else if (/\b(CLOG|CROCS)\b/i.test(upper)) {
    category = "Clogs";
  } else if (/\b(KIDS|CHILD|JUNIOR|BABY)\b/i.test(upper) || /^[MK]/i.test(size)) {
    category = "Kids Footwear";
  }

  // 7. Infer Model / Product Name from best informative line
  let model = "";
  const skipWords =
    /^(MRP|M\.R\.P|INCLUSIVE|ALL TAXES|QTY|QUANTITY|MFD|PKD|MANUFACTURED|MARKETED|CUSTOMER|CARE|EMAIL|WWW|HTTP|PACKED|DATE|SIZE|IND|UK|RATE|PRICE|NET|1 PAIR|PAIR)/i;
  for (const line of lines) {
    const cleaned = line.replace(/[^a-zA-Z0-9\s\-]/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned.length < 3 || cleaned.length > 42) continue;
    if (skipWords.test(cleaned)) continue;
    if (/^\d+$/.test(cleaned)) continue;
    if (article && cleaned.toUpperCase() === article) continue;
    model = cleaned;
    break;
  }

  if (!model) {
    if (company && article) {
      model = `${company} ${article}${colour ? ` ${colour}` : ""}`;
    } else if (article) {
      model = `Article ${article}`;
    }
  }

  const hits = [company, article, size, mrp].filter(Boolean).length;
  const confidence: ScannedLabel["confidence"] =
    hits >= 3 ? "high" : hits >= 2 ? "medium" : "low";

  return {
    barcode: defaults?.barcode,
    company: company || undefined,
    brand: company || undefined,
    model: model || undefined,
    article: article || undefined,
    size: size || undefined,
    mrp,
    purchasePrice,
    sellingPrice: mrp,
    colour: colour || undefined,
    category,
    itemType: defaults?.itemType || "Box",
    qualityTier: company ? "Company" : qualityTier,
    rawText: text,
    source: "ocr",
    confidence,
  };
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

  const maxDim = 1600;
  const scale = width > maxDim || height > maxDim ? Math.min(maxDim / width, maxDim / height) : 1;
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
