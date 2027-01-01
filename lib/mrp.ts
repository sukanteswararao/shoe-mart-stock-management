// Price-only parsing. Currency signs are not numeric characters. Never fix a
// suspected OCR error by automatically removing a leading digit from a price.
const currency = /^(?:\u20b9|\b(?:RS\.?|INR)\s*|\u20a8)\s*/i;

export function parsePrintedPrice(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 && value <= 100000 ? value : undefined;
  if (typeof value !== "string") return;
  let text = value.normalize("NFKC").trim().replace(/^(?:M[.\s]*R[.\s]*P\.?|MAXIMUM RETAIL PRICE)\s*[:.=-]*\s*/i, "");
  while (currency.test(text)) text = text.replace(currency, "");
  text = text.trim().replace(/\s*\/\s*-?\s*$/, "").replace(/\s*-\s*$/, "").trim();
  // Some printed stickers use 349-00 or 349,00 for rupees and paise.
  if (/^\d{1,6}\s*[-,]\s*\d{2}$/.test(text)) text = text.replace(/[-,]/, ".");
  // A separated '1 199' is ambiguous: it could be a currency glyph OCR'd
  // as 1, or a genuine 1199. Do not silently combine those characters.
  if (!/^(?:\d{1,6}|\d{1,3}(?:,\d{2})*,\d{3})(?:\s*\.\s*\d{1,2})?$/.test(text)) return;
  const n = Number(text.replace(/[,\s]/g, ""));
  return parsePrintedPrice(n);
}

export function hasCurrencyMarker(text: unknown): boolean {
  return typeof text === "string" && /\u20b9|\u20a8|\b(?:RS\.?|INR)(?=\s|\d|\u20b9|$)/i.test(text);
}

export function extraLeadingOne(wrong: number, correct: number): boolean {
  // Compare digit strings, preserving the cents instead of subtracting 1000.
  return wrong !== correct && String(wrong) === "1" + String(correct);
}

export function needsRupeeCheck(price?: number): boolean {
  return !!price && /^1\d{3,}(?:\.\d+)?$/.test(String(price));
}

export function reconcileVisionPrice(value: unknown, evidence?: string): number | undefined {
  const numeric = parsePrintedPrice(value);
  if (!evidence) return numeric;
  const printed = parsePrintedPrice(evidence);
  if (printed === undefined) return undefined;
  if (numeric === undefined || numeric === printed) return printed;
  // If exact transcribed currency evidence contradicts a spurious leading 1,
  // use that evidence. Other discrepancies require human review.
  return hasCurrencyMarker(evidence) && extraLeadingOne(numeric, printed) ? printed : undefined;
}

export function reconcileScannedPrice(ai?: number, local?: number, symbolVerified = false, barcode?: number): number | undefined {
  // Small prices may be legitimate, but an unreadable separator can turn
  // a three-digit sticker (349) into 34.9. An isolated low AI value without
  // independent matching evidence must be reviewed instead of prefilled.
  if (ai !== undefined && (ai < 100 || needsRupeeCheck(ai)) && local === undefined && barcode !== ai) return undefined;
  if (ai === undefined && needsRupeeCheck(local) && !symbolVerified && barcode !== local) return undefined;
  if (ai !== undefined && local !== undefined && ai !== local) {
    return symbolVerified && extraLeadingOne(ai, local) ? local : undefined;
  }
  return ai ?? local ?? barcode;
}

// Independently read the printed MRP a second time, not a previous model
// price or a barcode. Always require matching literal numeric evidence.
export function confirmVisionPrice(first?:number, second?:number, firstText?:string, secondText?:string):number|undefined {
  if(second===undefined || parsePrintedPrice(secondText)!==second)return;
  if(first===second && parsePrintedPrice(firstText)===first)return second;
  // When a single leading 1 is disputed, the correct read must be explicit
  // about the currency glyph. Otherwise leave it for manual review.
  if(first!==undefined && firstText && hasCurrencyMarker(secondText) &&
    extraLeadingOne(first,second) && !hasCurrencyMarker(firstText))return second;
}
