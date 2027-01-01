import { normalizeSize, isSize, normalizeArticleKey, normalized } from "./inventory";
import { parsePrintedPrice, reconcileVisionPrice } from "./mrp";
import type { ScannedLabel } from "./types";
export type VisionLabel = {
  company?: string; article?: string; model?: string; colour?: string;
  size?: string; mrp?: number; mrpText?: string; sizeOptions?: string[]; rawText?: string;
};
function cleanText(value:unknown, max=120) {
  if(typeof value!=="string") return undefined;
  const cleaned=value.trim().replace(/\s+/g," ").slice(0,max);
  return cleaned && !/^(?:unknown|null|n\/a|not (?:visible|readable)|unclear|none|\?)$/i.test(cleaned) ? cleaned : undefined;
}
export function normalizeVisionLabel(value:unknown): VisionLabel | undefined {
  if(!value || typeof value!=="object" || Array.isArray(value))return;
  const p=value as Record<string,unknown>;
  const rawSize=cleanText(p.size);
  // Some box stickers print a local/European pair, such as 08/42.
  const size=normalizeSize(rawSize?.replace(/^(\d{1,2})\s*\/\s*\d{2}$/,"$1"));
  const mrpText=cleanText(p.mrpText,60);
  const price=reconcileVisionPrice(p.mrp,mrpText);
  const rawText=cleanText(p.rawText,1000);
  const suppliedCompany=cleanText(p.company);
  const brandText=cleanText(p.brandText);
  // New API responses must include literal printed brand evidence. Retain
  // support for older saved QA payloads that predate the field.
  const literal=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
  const company="brandText" in p ? (suppliedCompany && brandText && rawText &&
    literal(suppliedCompany)===literal(brandText) &&
    (" "+literal(rawText)+" ").includes(" "+literal(brandText)+" ") ? suppliedCompany : undefined) : suppliedCompany;
  const result:VisionLabel={
    company, article:cleanText(p.article), model:cleanText(p.model), colour:cleanText(p.colour),
    size:isSize(size)?size:undefined, mrp:price, mrpText,
    sizeOptions:Array.isArray(p.sizeOptions)?[...new Set(p.sizeOptions.map(clean=>normalizeSize(cleanText(clean))).filter(isSize))]:undefined,
    rawText,
  };
  // Alphabetic article names (e.g. a word under ART) are valid article
  // identifiers. Recover only from this sticker's transcribed headings, not
  // from a previous scan or an assumed model name.
  if (!result.article && result.rawText) {
    const explicit=result.rawText.match(/\bART(?:ICLE)?(?:\s+NO\.?)?\s*[:.-]?\s+([A-Z0-9-]+)\s+COL(?:OU?R)?\b/i);
    if (explicit && (!result.model || normalized(result.model)===normalized(explicit[1]))) {
      result.article=explicit[1];
    }
    // Three-column grid: MRP | ART | COLOUR, then one row of values.
    // Require corroborating price and colour before separating its cells.
    const grid=result.rawText.match(/\b(MRP\s+)?ART(?:ICLE)?\s+COL(?:OU?R)?\s+((?:\u20b9\s*|RS\.?\s*)?\d+(?:\.\d{1,2})?(?:\/-)?)\s+([A-Z0-9-]+)\s+([A-Z]+)\s+SIZE\b/i);
    if (!result.article && grid && (grid[1] || normalized(result.company||"")==="GOODLAND") &&
        result.mrp!==undefined && result.mrp===parsePrintedPrice(grid[2]) && result.colour &&
        (normalized(result.colour)===normalized(grid[4]) || normalized(result.colour)===normalized(grid[3]+" "+grid[4]))) {
      result.article=grid[3];
      result.colour=grid[4];
    }
  }
  return Object.entries(result).some(([key,v])=>key!=="rawText"&&key!=="mrpText"&&key!=="sizeOptions"&&v!==undefined)?result:undefined;
}
export function normalizeVisionResponse(value:unknown) {
  if(!value||typeof value!=="object")return [];
  const response=value as Record<string,unknown>;
  const raw=Array.isArray(response.labels)?response.labels:[response];
  return raw.map(normalizeVisionLabel).filter((p):p is VisionLabel=>!!p).slice(0,60);
}

// Only combine size evidence for the current, already-checked sticker. A
// disagreement is safer to leave unselected than to add stock to a wrong size.
export function reconcileScannedSize(ai?:string, local?:string, barcode?:string):string {
  const vision=normalizeSize(ai), printed=normalizeSize(local), encoded=normalizeSize(barcode);
  const sizes=[vision,printed,encoded].filter(isSize);
  return new Set(sizes).size===1?sizes[0]:"";
}

// Prefer a separately printed model name to the article-code fallback, but
// do not borrow a name from a different label or an older inventory record.
export function reconcilePrintedModel(ai:ScannedLabel|null, local:ScannedLabel|null, article?:string):string|undefined {
  const distinct=(model?:string)=>!!model&&(!article||normalizeArticleKey(model)!==normalizeArticleKey(article));
  if(distinct(ai?.model))return ai?.model;
  if(distinct(local?.model))return local?.model;
  return ai?.model||local?.model||article;
}

// The second read only sees separate printed cells from the current photo.
// Do not split a legitimate article unless both readings reconstruct exactly
// the original combined token and the size is a valid numeric shop size.
export function reconcileFocusedCells(ai:ScannedLabel, focused:ScannedLabel|null):ScannedLabel {
  if(!ai.size && ai.article && focused?.article && focused.size && /^([1-9]|1[0-4])$/.test(focused.size) &&
    normalizeArticleKey(ai.article)===normalizeArticleKey(focused.article+focused.size)) {
    return {...ai,article:focused.article,size:focused.size,model:!ai.model||normalizeArticleKey(ai.model)===normalizeArticleKey(ai.article)?focused.article:ai.model};
  }
  if((ai.mrp===undefined||ai.mrp<100) && focused?.mrp && focused.mrp>=100 && focused.mrpText &&
    parsePrintedPrice(focused.mrpText)===focused.mrp &&
    (ai.mrp===undefined || String(ai.mrp).replace(/\./g,"")===String(focused.mrp))) {
    return {...ai,mrp:focused.mrp,mrpText:focused.mrpText,sellingPrice:focused.mrp};
  }
  return ai;
}

// Correct a joined size suffix only with independent OCR from both cells of
// this sticker, matching brand, colour and MRP. Never split a legitimate SKU
// solely because it ends in a size-like number.
export function reconcileJoinedArticleSize(ai: ScannedLabel | null, local: ScannedLabel | null): ScannedLabel | null {
  if (!ai || !local?.articleSizeSeparated || ai.size || !ai.article || !local.article || !isSize(local.size || "")) return ai;
  if (!ai.company || !local.company || normalized(ai.company)!==normalized(local.company) ||
      !ai.colour || !local.colour || normalized(ai.colour)!==normalized(local.colour) ||
      !ai.mrp || ai.mrp!==local.mrp) return ai;
  if (normalizeArticleKey(ai.article)!==normalizeArticleKey(local.article+local.size)) return ai;
  return {...ai, article:local.article, size:local.size,
    model:!ai.model||normalizeArticleKey(ai.model)===normalizeArticleKey(ai.article)?local.article:ai.model};
}
