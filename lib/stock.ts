import { PaymentMode, Product, ScannedLabel } from "./types";
import {
  createEmptySizeMap, findMatchingProduct, getAvailableForSize,
  normalizeArticleKey, normalizeBarcode, groupKey, isSize, productSizes, normalizeSize,
} from "./inventory";

export type Mode = "in" | "out";
export type Line = {
  product: Product;
  size: string;
  quantity: number;
  code: string;
  photo?: Blob;
  price?: number;
  paymentMode?: PaymentMode;
};

export function newProduct(label: Partial<ScannedLabel> = {}): Product {
  return {
    id: "", company: label.company || "", brand: label.brand || label.company || "",
    model: label.model || "", article: label.article || "", category: label.category || "Slippers",
    colour: label.colour || "", nickname: "", itemType: label.itemType || "Box",
    qualityTier: label.qualityTier || "Company", barcodes: [], barcodeSizes: {},
    purchasePrice: label.purchasePrice || 0, sellingPrice: label.sellingPrice || label.mrp || 0,
    mrp: label.mrp || 0, sizeOptions: label.sizeOptions, stock: createEmptySizeMap(), sold: createEmptySizeMap(),
  };
}

export const identity = groupKey;

export function matchScan(products: Product[], label: ScannedLabel) {
  const code = normalizeBarcode(label.barcode || "");
  const found = findMatchingProduct(products, label);
  const detail = found?.boxDetails?.[code];
  const product = found && {
    ...found,
    colour: label.colour || detail?.colour || found.colour,
    mrp: label.mrp || detail?.mrp || found.mrp,
  };
  const linked = product?.barcodeSizes?.[code];
  const size = normalizeSize((typeof linked === 'string' && linked) || label.size);
  return { product, size: isSize(size) ? size : "", code };
}

/** A photo is fresh evidence, not a barcode-only lookup. Require all grouping fields. */
export function matchSticker(products: Product[], label: ScannedLabel) {
  const code = normalizeBarcode(label.barcode || "");
  const size = normalizeSize(label.size);
  const exact = label.company && label.article && label.colour
    ? products.filter(p => identity(p) === identity(newProduct(label))) : [];
  const linked = code && products.some(p => p.barcodes.some(b => normalizeBarcode(b) === code) && !exact.includes(p));
  return { product: exact.length === 1 ? exact[0] : undefined, size: isSize(size) ? size : "",
    code: linked ? "" : code, conflict: Boolean(linked) };
}

export function validateProduct(p: Product) {
  if (p.itemType === "Loose" && !(p.model || p.nickname || p.article).trim()) throw Error("Enter a model name.");
  if (p.itemType === "Box" && !normalizeArticleKey(p.article)) throw Error("Enter an article number.");
  if (![p.purchasePrice, p.sellingPrice, p.mrp].every(n => Number.isFinite(n) && n >= 0))
    throw Error("Check the prices.");
  if (!Number.isFinite(p.gstRate ?? 0) || (p.gstRate ?? 0) < 0 || (p.gstRate ?? 0) > 100) throw Error("Enter a GST rate from 0 to 100.");
  for (const s of productSizes(p)) {
    const count = p.stock[s] ?? 0;
    if (!Number.isSafeInteger(count) || count < (p.sold[s] || 0))
      throw Error("Check the quantity for size " + s + ".");
  }
}

// Replay pending lines against the latest inventory. One row can have many sizes
// and several barcodes. An empty mapping means a code is shared between sizes.
export function applyLine(products: Product[], line: Line, mode: Mode) {
  const { size, quantity, product } = line;
  const code = normalizeBarcode(line.code);
  if (!isSize(size) || !Number.isSafeInteger(quantity) || quantity < 1)
    throw Error("Choose a size and a whole number of pairs.");
  if (line.price !== undefined && (!Number.isFinite(line.price) || line.price <= 0))
    throw Error("Enter a selling price above zero.");
  const hits = products.filter(p => product.id ? p.id === product.id : identity(p) === identity(product));
  if (hits.length > 1) throw Error("Several articles match. Choose one from the list.");
  const old = hits[0];
  if (old && identity(old) !== identity(product) && mode === "in")
    throw Error("The article or colour changed. Check the sticker and scan again.");
  if (!old && (product.id || mode === "out")) throw Error("Article unavailable. Refresh inventory.");
  if (code && products.some(p => p !== old && p.barcodes.some(b => normalizeBarcode(b) === code)))
    throw Error("That barcode belongs to another article.");
  const next = old ? { ...old } : { ...product, stock: createEmptySizeMap(), sold: createEmptySizeMap(), barcodes: [] as string[], boxDetails: {}, barcodeSizes: {} as Record<string, string> };
  if (mode === "out") {
    const left = getAvailableForSize(next, size);
    if (left < quantity) throw Error(next.article + " · Size " + size + " has only " + left + " left.");
    next.sold = { ...next.sold, [size]: (next.sold[size] || 0) + quantity };
  } else {
    if (!next.colour && product.colour) next.colour = product.colour;
    if (product.model) next.model = product.model;
    if (product.mrp) next.mrp = product.mrp;
    if (product.purchasePrice || product.gstRate !== undefined) next.purchasePrice = product.purchasePrice;
    if (product.gstRate !== undefined) next.gstRate = product.gstRate;
    if (product.sizeOptions) next.sizeOptions = [...new Set([...(old?.sizeOptions || []), ...product.sizeOptions, size])];
    if (line.price !== undefined) next.sellingPrice = line.price;
    next.stock = { ...next.stock, [size]: (next.stock[size] || 0) + quantity };
    next.lastScannedAt = new Date().toISOString();
  }
  if (code) {
    if (mode === "in") {
      next.boxDetails = { ...next.boxDetails, [code]: { colour: product.colour, mrp: product.mrp } };
    }
    const sizes = next.barcodeSizes || {};
    const shared = Object.hasOwn(sizes, code) && sizes[code] !== size;
    next.barcodes = Array.from(new Set([...next.barcodes, code]));
    next.barcodeSizes = { ...sizes, [code]: shared ? "" : size };
  }
  validateProduct(next);
  return { old, next, products: [next, ...products.filter(p => p !== old)] };
}

export function preview(products: Product[], lines: Line[], mode: Mode) {
  return lines.reduce((rows, line) => applyLine(rows, line, mode).products, products);
}

export function searchProduct(p: Product, query: string) {
  const sizeQuery = query.trim().match(/^size\s+(.+)$/i);
  if (sizeQuery) return getAvailableForSize(p, normalizeSize(sizeQuery[1])) > 0;
  return [p.company, p.brand, p.article, p.model, p.nickname, p.category, p.colour,
    p.itemType, p.qualityTier, ...productSizes(p).filter(s => getAvailableForSize(p,s)>0).map(s => "size "+s), String(p.mrp), String(p.sellingPrice), ...p.barcodes].join(" ").toLowerCase().includes(query.trim().toLowerCase());
}
