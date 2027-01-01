import { normalizeSize } from "./inventory";
import { ItemType, QualityTier, ScannedLabel } from "./types";

const KNOWN_BRANDS: Array<{ name: string; aliases: string[]; tier: QualityTier }> = [
  { name: "Sindhe", aliases: ["SINDHE", "SINDHE CHAPPALS"], tier: "Company" },
  { name: "Ortho Care", aliases: ["ORTHO CARE", "ORTHOCARE"], tier: "Company" },
  { name: "Andaaz", aliases: ["ANDAAZ"], tier: "Company" },
  { name: "Indus Gold", aliases: ["INDUS GOLD", "INDUSGOLD"], tier: "Company" },
  { name: "Indus", aliases: ["INDUS", "BACHAPAN SE PEHNO", "BACHPAN SE PEHNO"], tier: "Company" },
  { name: "Goodland", aliases: ["GOODLAND"], tier: "Company" },
  { name: "Gel-lite", aliases: ["GEL-LITE", "GEL LITE"], tier: "Company" },
  { name: "Walkline", aliases: ["WALKLINE", "WALK LINE"], tier: "Company" },
  { name: "Redwood", aliases: ["REDWOOD"], tier: "Company" },
  { name: "Florex", aliases: ["FLOREX"], tier: "Company" },
  { name: "Zengo", aliases: ["ZENGO", "ZEN GO"], tier: "Company" },
  { name: "Orose", aliases: ["OROSE"], tier: "Company" },
  { name: "B4U", aliases: ["B4U"], tier: "Company" },
  { name: "Paragon", aliases: ["PARAGON", "PAR-", "FARAQON", "PARAG0N", "PARAGOL", "PARALITE", "SOLEA", "SOLE A"], tier: "Company" },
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
  "MEHANDI", "BRONZ", "CHERRY", "CHR", "BR", "BK", "TEN", "FULL PINK", "SKY BLUE",
  "PLUM", "MOON BLUE", "BLACK/ORANGE", "BLUE/SKY", "BLK/ORANGE", "BL/SKY", "LHT/GRY", "LHF/GRY", "TAN/CRM", "MEHENDI",
  "GOLD",
  "SILVER",
];

const COLOUR_MAP: Record<string, string> = {
  BLK: "Black",
  BRN: "Brown",
  BLU: "Blue",
  WHT: "White",
  GRN: "Green",
  GRAY: "Grey", TEN:"TEN", CHR: "CHR", BR: "BR", BK: "BK",
  "BLK/ORANGE":"Black/Orange", "BL/SKY":"Blue/Sky", "LHT/GRY":"LHT/GRY", "LHF/GRY":"LHF/GRY", "TAN/CRM":"Tan/CRM", MEHENDI:"Mehandi",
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
  const original = (rawText || "").replace(/\r/g,"").replace(/[|¦]/g," ").replace(/[–—]/g,"-");
  // A brand can be printed in the marketing line. Use only a known brand,
  // never the factory, contact or address as the shop's company.
  const contextBrand = original.match(/\b(?:INDUS\s+FOOTPRINT|INDUSSHOESINDIA|WALKAROO\s+INTERNATIONAL|WALKAROO\.IN|BATA\s+INDIA|PARAGON\s+POLYMER|SINDHE\s+CHAPPALS)\b/i)?.[0];
  const field = /\b(?:BRAND|COMPANY|ART(?:ICLE)?|MODEL|STYLE|S[I1]ZE|SZ|UK|COL(?:OU?R)?|CLR|M[. ]*R[. ]*P|MAXIMUM RETAIL PRICE)\b/i;
  const metadata = /\b(?:MANUFACTURED|MANUFACTURER|MARKETED|FACTORY|REGD|OFFICE|CUSTOMER CARE|ADDRESS|PACKED BY|MFG|MFD|MADE IN|PINCODE|GSTIN|TALUK|DISTRICT|ROAD|INDUSTRIAL|EMAIL|PHONE|PLOT NO)\b/i;
  let inAddress = false;
  const text = original.split(/\r?\n/).map(line=>{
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
  const upper = text.toUpperCase()
    .replace(/\b(?:S[1I]Z[EF]|5IZE)\b/g,"SIZE")
    .replace(/\b(?:C[0O][L1]|C[0O]L[0O]U?R|CO(?= *:))\b/g,"COL")
    .replace(/\bART[ .]*N[0O]\b/g,"ART NO")
    // A column break can detach the final article digit before the IS mark.
    .replace(/\b(ART[. :#-]*\d{3,6}) +(\d)(?=\s+IS\s+\d{4}\b)/g,"$1$2")
    .replace(/\bMR[PР]\b/g,"MRP").replace(/\n\s*\n/g, "\n").replace(/[ \t]+/g, " ");
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Detect Brand / Company
  let company = "";
  let qualityTier: QualityTier = defaults?.qualityTier || "Normal";
  const brandText = upper.replace(/[^A-Z0-9 -]/g," ");
  for (const brand of KNOWN_BRANDS) {
    if (brand.aliases.some(alias => alias.endsWith("-") ? upper.includes(alias) :
        (" "+brandText+" ").includes(" "+alias.trim()+" "))) {
      company = brand.name;
      qualityTier = "Company";
      break;
    }
  }

  // Prefer named fields over bare numbers, dates, batch codes and EANs.
  const printedBrand = upper.match(/\b(?:BRAND|COMPANY)(?: NAME)?[. :\-]+([A-Z][A-Z &]{1,26}?)(?=\s+(?:ART|SIZE|MODEL|COL\b|MRP)|[^A-Z &]|$)/)?.[1];
  if (printedBrand) company = titleCase(printedBrand.trim());

  if (!company && contextBrand) company = KNOWN_BRANDS.find(b=>contextBrand.toUpperCase().startsWith(b.name.toUpperCase()))?.name || "";
  if (!company && lines[0] && /^[a-z][a-z &-]{2,23}$/i.test(lines[0]) && /[a-z]{2,} [a-z]{2,}/i.test(lines[0]) &&
      !field.test(lines[0]) && !/LADIES|GENTS|KIDS|CONTENT|COMMODITY|FOOTWEAR|QTY|PAIR|SLIPPER|SHOE|SANDAL|TAX|PRODUCT|INDIA|CARE|OFFICE|CUSTOMER|CERTIFICATION/i.test(lines[0]) &&
      !KNOWN_COLOURS.includes(lines[0].toUpperCase()) && /^\s*(?:ART|MODEL|STYLE|ITEM)\b/i.test(lines[1]||"")) company=titleCase(lines[0]);
  // Recognize observed label families without treating a factory or address as brand.
  const source = original.toUpperCase();
  if (/\b(?:WALKAROO|VEKESY\s*FOOTCARE|WALKARO[O0]\.IN)\b/.test(source) ||
      /\bW(?:G|GR|L|C)?[0-9S]{3,7}\b/.test(upper) && /\b(?:SIZE|MRP)\b/.test(upper) && /BIS|6721|COMMODITY/.test(source)) company="Walkaroo";
  if (/\b(?:SALONI|BALONI)\s*-\s*\d+\b/.test(upper) && /FINE\s+POLYME/i.test(source)) company="Gel-lite";
  if (/\bCOMFY\s*-\s*P\s*-\s*\d+\b/.test(upper) && /\b(?:SIZE|MRP|COLOUR)\b/.test(upper)) company="Walkline";
  if (/\b(?:ZENGO|ZEN\s*GO)\b/.test(source) || /\bAURA\s*-\s*\d+\b/.test(upper) && /LAKSHMI\s+FOOTW/i.test(source)) company="Zengo";
  if (/\bIPAD\s*-\s*\d+\b/.test(upper) && /\b(?:TODAY|SAI INTERNATIONAL)\b/.test(source)) company="Today";
  if (/\b(?:GOODLAND|GOANTANP)\b/.test(source) || /MRP\s+ART\s*\[?COL(?:OU?R)?\b/.test(upper) && /CONTENT ONE PAIR/i.test(upper)) company="Goodland";
  if (/\b(?:[1I]G|NG)\s*-\s*\d{3}\b/.test(upper) && /A-?ONE|MEHANDI|INDUS/.test(source)) company="Indus Gold";
  if (!company && /\bN-?WALK-?\d+\b/.test(upper) && /RACE|B4U/.test(source)) company="B4U";
  if (!company && /\bR-\d{3}\b/.test(upper) && /\bART\s*NO\b/.test(upper) && /\bSIZE\b/.test(upper)) company="Redwood";

  let article = "";
  const articlePatterns = [
    // Bata prints a parent code and a full seven-digit article, often split by OCR.
    /\b((?:87\d|86\d|85\d)\s*[-–—]\s*\d{4})\b/,
    /\bART(?:[I1]CLE)?[. :#-]*(?:N[O0]\.?|NUMBER|CODE|ID)?[. :#=\-]*\n? *([A-Z0-9]+(?: *[-/] *[A-Z0-9]+)*)\b/,
    /\b(?:STYLE|MODEL|ITEM|PRODUCT|DESIGN|SKU|CAT)\b[.\s:#-]*(?:N[O0]\.?|NUMBER|CODE|ID)?[. :#=\-]*\n?[ ]*([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/,
    /\bCODE[. :#=\-]+([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/,
    /^\s*(W[A-Z]{0,3}\d{3,7})\b/m,
    /^\s*([A-Z][A-Z0-9]*(?:-[A-Z]{1,9})?-\d{1,6}[A-Z]?)\s*(?=\b(?:SIZE|COL(?:OU?R)?|MRP|BLACK|BLUE|GREY|RED|TAN|BEIGE)\b|\n|$)/m,
    /\b((?:PAR|WLK|BAT|CMP|SPX|FLT|VKC|RLX|LIB|ACT)\d{2,7}[A-Z]?)\b/,
  ];
  for (const pattern of articlePatterns) {
    const candidate = upper.match(pattern)?.[1];
    if (!candidate || candidate.length > 20 || /^(?:TYPE|DATE|LOT|BATCH|IS|BNO|HARYANA|KARNATAKA|TELANGANA|BENGALURU|ALURU|DELHI|INDIA|PLOT)-/.test(candidate) || !/\d/.test(candidate) || /^\d{12,14}$/.test(candidate)) continue;
    article = candidate.replace(/\s+/g,"").replace(/[–—]/g,"-");
    break;
  }

  // Brand-specific bare article formats, never QR identifiers or addresses.
  if (company==="Paragon" && !/\b(?:CUSHION|PRINCESS)\b/.test(upper)) {
    const printed=upper.match(/\b(\d{4,6}[A-Z])\b/)?.[1];
    if(printed) article=printed;
    else if(!/\b(?:ART(?:ICLE)?|MODEL|STYLE)\b/.test(upper)) article="";
  }
  if(company==="Walkaroo") {
    const code=upper.match(/\b(W(?:G|GR|L|C)?[0-9S]{3,7})\b/)?.[1];
    if(code)article=code.replace(/(?<=\d)S|S(?=\d)/g,"5");
  }
  if(company==="Gel-lite") {const code=upper.match(/\b(?:SALONI|BALONI)\s*-\s*(\d{1,3})\b/)?.[1];if(code)article="SALONI-"+code;}
  if(company==="Indus Gold") {const code=upper.match(/\b(?:IG|1G|NG)\s*-\s*(\d{3})\b/)?.[1];if(code)article="IG-"+code;}
  if (!company && /^W(?:G|GR)?\d{3,7}$/.test(article) && /WALKAROO/i.test(original)) company = "Walkaroo";
  // Horizontal tables may put data under column headings.
  const table = upper.match(/\bMRP\s+ART(?:ICLE)?\s+\[?COL(?:OU?R)?\s+(\d{2,5})(?:[/. -]+)?\s*\[?([A-Z0-9-]+)\s+\[?([A-Z]+)\b/);
  if (table) article = table[2];
  if (!article) {
    const named = upper.match(/\bART(?:ICLE)?(?: NO)?[.:# -]+([A-Z]{3,18})(?=\s*(?:\n|$|COL\b|SIZE\b))/)?.[1];
    if (named && !/^(?:NAME|NUMBER|SIZE|COLOUR|COLOR|COL|CODE|MRP|LADIES|FOOTWEAR)$/.test(named)) article = named;
  }

  let size = "";
  for (const pattern of [
    /\b(?:S[I1]ZE|SZ)(?=\b|\d)[ .:#()=\-]*(?:NO[. :]*)?(?:(?:UK|IND(?:IA)?)(?:\s*\/\s*(?:UK|IND(?:IA)?))?)?[ .:#()=\-]*\n? *(M[1-5]|K(?:[5-9]|1[0-3])|[0O]?[1-9]|1[0-4]|S)\b(?![.,]\d)(?!\s*(?:CM|MM)\b)/,
    /\b(?:UK|IND(?:IA)?)\b[ .:#()=\-]*([0O]?[1-9]|1[0-4])\b(?![.,]\d)/,
    /\b(M[1-5]|K(?:[5-9]|1[0-3]))\b/,
  ]) {
    const token = upper.match(pattern)?.[1];
    if (token) {
      size = normalizeSize(token.replace(/^O/, "0").replace(/^S$/, "5"));
      break;
    }
  }

  if (!size && /\bSIZE\b/.test(upper)) {
    // A large size in the first column often lands on the next OCR row.
    const separate = upper.match(/\bSIZE[: .-]*ART[^\n]*? +([0O]?[1-9]|1[0-4]) +COL\b/) ||
      upper.match(/(?:^|\n) *([0O]?[1-9]|1[0-4]) *(?=COL\b|MRP\b|GOODLAND\b|\n|$)/m) ||
      upper.match(/\bSIZE *[:.-]* *\d{2}(?:\.\d)? *CM +([0O]?[1-9]|1[0-4])\b/) ||
      upper.match(/\bSIZE *[:.-]* *MRP *[:.-]*\s+([0O]?[1-9]|1[0-4]) +\d{3,5}/);
    if (separate) size = normalizeSize(separate[1].replace(/^O/,"0"));
  }

  if(!size && company==="B4U") {const pair=upper.match(/\b([1-9]|1[0-4])\s*[/|]\s*(?:3[3-9]|4\d|50)\b/);if(pair)size=pair[1];}
  if(!size && company==="Goodland") {const g=upper.match(/\bSIZE\b[^\n]*\n\s*(0?[1-9]|1[0-4])\b/);if(g)size=String(Number(g[1]));}
  // Restrict the price to the printed MRP field. Never substitute a date,
  // discount, wholesale price or an unrelated currency amount.
  const priceTag = /\b(?:M[. ]*R[. ]*P(?:\s*\/\s*USP)?|MAX(?:IMUM)?[. \n]+RETAIL[ \n]+PRICE)(?=\b|\d)/;
  const currency = /(?:\u20b9|\u00a3|\u20ac|\bRS\.?|\bINR)\s*/;
  function amount(value: string) {
    const cleaned = value.replace(/^[ .:=-]*(?:\u20b9|\u00a3|\u20ac|[?₹¥%*]|RS\.?|INR|[ZTRF](?= *\d{3}))/,"")
      .replace(/^[ .:=\-]*(?:\([^)\n]{1,38}\))?[ .:=\-]*\n? */,"")
      .replace(/^(?:\u20b9|\u00a3|\u20ac|RS\.?|INR|[?])/,"").replace(/^[ .:=\-]*\n? */,"");
    // A currency sign misread as a separated '1' is not a reliable price.
    // Preserve actual four-digit and comma-separated amounts, e.g. 1,199.
    if (/^1\s+\d{2,4}(?:[.,]\d{1,2})?(?!\d)/.test(cleaned)) return;
    const match = cleaned.match(/^(\d{1,2}, *\d{3}|\d(?: *\d){1,4})(?: *[.,-] *([0-9O]{1,2}))?(?![A-Z0-9]| *[.,/] *\d| *%| *\d)/);
    if (!match) return;
    const split=match[1].match(/^(\d{2,4}) (\d{2})$/);
    const valueInRs = split && !match[2] ? Number(split[1]+"."+split[2]) : Number(match[1].replace(/[ ,]/g, "") + "." + (match[2] || "00").replace(/O/g,"0"));
    if (valueInRs > 0 && valueInRs <= 99999) return valueInRs;
  }
  const tagged = upper.split(priceTag);
  let mrp = tagged.length > 1 ? amount(tagged[1]) : undefined;
  if (table) mrp = Number(table[1]);
  if (size && tagged.length === 2 && /\bSIZE[ .:-]*MRP\b/.test(upper) && /^\s*[:.-]*\s*\d{1,2} +\d{3,5}/.test(tagged[1])) {
    const pair = tagged[1].match(/(\d{1,2}) +(\d{3,5})(?:\.(\d{1,2}))?(?!\d| *\/\d)/);
    if (pair && normalizeSize(pair[1])===size) mrp = Number(pair[2]+"."+(pair[3]||"00"));
  }
  if (tagged.length === 1) {
    const prices = lines.map(l => l.toUpperCase()).filter(l => currency.test(l) &&
      !/\b(?:WSP|COST|NET|RATE|PURCHASE|DISCOUNT|OFF|SAVE|SELLING|OFFER|SALE|SP)\b/.test(l));
    if (prices.length === 1) mrp = amount(prices[0].slice(prices[0].search(currency)));
  }
  // 5. Detect Colour
  const namedColour = table?.[3] || upper.match(/\b(?:COL(?:OU?R)?|CLR)[. :#=\-]*\n? *(?:\d{2,4}\s*[-–—]\s*)?((?:(?:MOON|DARK|LIGHT|NAVY|SKY|FULL) )?[A-Z]{2,14}(?:\/[A-Z]{2,10})?)\b/)?.[1];
  let colour = namedColour && !/^(SIZE|MRP|ART|ARTICLE|PACKED|MODEL|PRICE)$/.test(namedColour)
    ? COLOUR_MAP[namedColour] || titleCase(namedColour) : "";
  for (const col of [...KNOWN_COLOURS].sort((a,b)=>b.length-a.length)) {
    const regex = new RegExp(`\\b${col}\\b`, "i");
    if (!colour && regex.test(upper)) {
      colour = COLOUR_MAP[col] || titleCase(col);
      break;
    }
  }

  if(company==="Paragon" && /\b(?:CUSHION|PRINCESS)\b/.test(upper) && !/\b(?:ART(?:ICLE)?|STYLE)\s*(?:NO\b|:)/.test(upper))article="";
  if (!namedColour && /\bTAN\/CRM\b/.test(upper)) colour = "Tan/CRM";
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
  source: HTMLVideoElement | HTMLImageElement | File | Blob,
  transform?: (image:HTMLCanvasElement)=>HTMLCanvasElement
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

  const scale = Math.min(4, Math.max(1150, Math.min(2048, Math.max(width,height))) / Math.max(width,height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const original = document.createElement("canvas");
  original.width = targetW;
  original.height = targetH;
  drawFn(original.getContext("2d")!, targetW, targetH);
  const canvas=transform ? transform(original) : original;
  const ctx=canvas.getContext("2d")!;
  // Subtle grayscale + contrast boost for printed labels
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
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
