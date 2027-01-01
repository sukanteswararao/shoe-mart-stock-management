import { ALL_SIZES, InventoryItem, Product, ProductMeta, QualityTier, Sale } from "./types";

/**
 * Normalize an article/model identifier so "PAR-01", "par 01", and "PAR01"
 * reliably group onto a single row while keeping "01" and "003" distinct.
 */
export function normalizeArticleKey(value: string): string {
  return (value || "")
    .trim()
    .toUpperCase()
    .replace(/\b(ART|ARTICLE|NO|MODEL|STYLE|CODE)\b[:.\-#\s]*/gi, "")
    .replace(/[^A-Z0-9]/g, "");
}

export function normalizeBrandKey(value: string): string {
  return (value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function normalizeBarcode(value: string): string {
  return (value || "").trim().replace(/\s+/g, "").toUpperCase();
}

export function normalizeSize(raw?: string): string {
  if (!raw) return "";
  return raw.trim().toUpperCase().replace(/^(?:(?:SIZE|SZ|UK|INDIA|IND|NO)[.:()\/\s-]*)+/, "").replace(/^0+(\d+)$/, "$1");
}

export function getAvailableForSize(p: Product, size: string): number {
  return Math.max(0, (p.stock[size] || 0) - (p.sold[size] || 0));
}

export function isSize(size: string) {
  return /^(?:(?:[1-9]\d?)(?:\.5)?|[A-Z]{1,4}\d{0,2})$/.test(size);
}
const sizeOrder = new Intl.Collator("en",{numeric:true});
export function productSizes(p: Product) {
  return [...new Set([...ALL_SIZES,...Object.keys(p.stock),...Object.keys(p.sold)])]
    .filter(isSize).sort(sizeOrder.compare);
}
export function normalized(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g," ").toUpperCase();
}
export function groupKey(p: Product) {
  return JSON.stringify(p.itemType === "Loose"
    ? ["loose",normalized(p.model || p.nickname || p.article),normalized(p.colour)]
    : ["box",normalized(p.company || p.brand),normalizeArticleKey(p.article),normalized(p.colour)]);
}
export function inventoryItem(p: Product): InventoryItem {
  const loose = p.itemType === "Loose";
  return {
    id:p.id, itemType:loose ? "loose" : "box", company:p.company, photoUrl:p.photoUrl,
    articleNumber:loose ? "" : p.article, customModelName:loose ? p.model || p.nickname || p.article : "",
    color:p.colour, mrp:p.mrp, updatedAt:p.updatedAt || p.lastScannedAt || p.createdAt,
    sizes:Object.fromEntries(getActiveSizes(p).map(s => [s,getAvailableForSize(p,s)])),
  };
}

export function getProductTotalStock(p: Product): number {
  return productSizes(p).reduce((sum, size) => sum + (p.stock[size] || 0), 0);
}

export function getProductTotalSold(p: Product): number {
  return productSizes(p).reduce((sum, size) => sum + (p.sold[size] || 0), 0);
}

export function getProductAvailable(p: Product): number {
  return productSizes(p).reduce(
    (sum, size) => sum + Math.max(0, (p.stock[size] || 0) - (p.sold[size] || 0)),
    0
  );
}

export function getActiveSizes(p: Product): string[] {
  return productSizes(p).filter((size) => (p.stock[size] || 0) > 0 || (p.sold[size] || 0) > 0);
}

export function getAvailableSizes(p: Product): string[] {
  return productSizes(p).filter((size) => getAvailableForSize(p, size) > 0);
}

export function getProductStatus(p: Product): "In Stock" | "Low Stock" | "Out of Stock" {
  const avail = getProductAvailable(p);
  if (avail === 0) return "Out of Stock";
  const active = getActiveSizes(p);
  const hasLowSize = active.some((s) => {
    const a = getAvailableForSize(p, s);
    return a > 0 && a <= 3;
  });
  if (avail <= 3 || hasLowSize) return "Low Stock";
  return "In Stock";
}

export function getProductDisplayName(p: Product): string {
  if (p.itemType === "Loose") return p.model || p.nickname || p.article;
  const brand = (p.brand || p.company || "").trim();
  const model = (p.model || "").trim();
  if (!brand) return model || p.article || "Unnamed Footwear";
  if (!model) return brand;
  if (model.toLowerCase().startsWith(brand.toLowerCase())) return model;
  return `${brand} ${model}`;
}

export function formatINR(value: number): string {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${n.toLocaleString("en-IN", {
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  })}`;
}

/** A code identifies one product. Never guess between multiple brands. */
export function findMatchingProduct(
  products: Product[],
  query: { colour?: string; barcode?: string; article?: string; company?: string; brand?: string }
): Product | undefined {
  const code = normalizeBarcode(query.barcode || "");
  if (code) {
    const hits = products.filter(p => p.barcodes.some(b => normalizeBarcode(b) === code));
    if (hits.length) return hits.length === 1 ? hits[0] : undefined;
  }
  const article = normalizeArticleKey(query.article || (/^[a-z0-9-]+$/i.test(code) ? code : ""));
  if (!article) return;
  const company = normalized(query.company || query.brand || "");
  const colour = normalized(query.colour || "");
  const hits = products.filter(p => p.itemType === "Box" &&
    normalizeArticleKey(p.article) === article &&
    (!company || normalized(p.company || p.brand) === company) &&
    (!colour || normalized(p.colour) === colour)
  );
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * Serialize stock, sold, and extended metadata inside the existing `sizes_stock` JSONB
 * column so all new features persist immediately without breaking existing Supabase tables.
 */
export function buildSizesStockPayload(product: Product) {
  const meta: ProductMeta = {
    updatedAt: new Date().toISOString(), groupKey: groupKey(product),
    nickname: (product.nickname || "").trim(),
    mrp: Number(product.mrp || 0),
    itemType: product.itemType || "Box",
    qualityTier: product.qualityTier || "Company",
    barcodes: Array.from(
      new Set((product.barcodes || []).map(normalizeBarcode).filter(Boolean))
    ),
    boxDetails: product.boxDetails || {},
    barcodeSizes: product.barcodeSizes || {},
    costs: product.costs,
    sizeOptions: product.sizeOptions,
    gstRate: product.gstRate ?? 0,
    revision: product.revision,
    lastScannedAt: product.lastScannedAt || new Date().toISOString(),
  };

  return {
    stock: product.stock,
    sold: product.sold,
    meta,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapDbProduct(row: any): Product {
  const sizesData = row?.sizes_stock || {};
  const meta: ProductMeta = sizesData.meta || {};
  const sellingPrice = Number(row?.selling_price || 0);
  const purchasePrice = Number(row?.purchase_price || 0);
  const rawMrp = Number(meta.mrp ?? row?.mrp ?? 0);

  return {
    id: String(row.id),
    company: row.company_name || "",
    brand: row.brand_name || "",
    model: row.model_number || "",
    article: row.article_number || "",
    category: row.category || "Slippers",
    colour: row.colour || "",
    purchasePrice,
    mrp: rawMrp,
    sellingPrice,
    nickname: (meta.nickname ?? row?.nickname ?? "") as string,
    itemType: String(meta.itemType ?? row?.item_type).toLowerCase() === "loose" ? "Loose" : "Box",
    updatedAt: meta.updatedAt || row.updated_at,
    qualityTier: (meta.qualityTier ?? row?.quality_tier ?? "Company") as QualityTier,
    barcodes: Array.isArray(meta.barcodes) ? meta.barcodes : [],
    stock: sizesData.stock || {},
    sold: sizesData.sold || {},
    photoUrl: row.photo_url || "",
    createdAt: row.created_at,
    boxDetails: meta.boxDetails || {},
    barcodeSizes: meta.barcodeSizes || {},
    costs: meta.costs,
    sizeOptions: Array.isArray(meta.sizeOptions) ? meta.sizeOptions.filter(isSize) : undefined,
    gstRate: Number(meta.gstRate ?? 0),
    revision: meta.revision,
    lastScannedAt: meta.lastScannedAt,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapDbSale(row: any, productsById?: Map<string, Product>): Sale {
  const matched = row.product_id ? productsById?.get(String(row.product_id)) : undefined;
  const name = String(row.product_name || matched?.model || "Footwear Item");
  const suffix = name.match(/ · \[SM:(Cash|UPI)\]$/);
  const payment = row.payment_mode || suffix?.[1];
  const recorded = matched?.costs?.findLast(c => Date.parse(c.from) <= Date.parse(row.created_at));
  return {
    unitCost: recorded?.value ?? matched?.purchasePrice,
    estimatedCost: !recorded,
    id: String(row.id),
    orderId: row.order_id ? String(row.order_id) : undefined,
    productId: row.product_id ? String(row.product_id) : undefined,
    productName: suffix ? name.slice(0,-suffix[0].length) : name,
    photoUrl: matched?.photoUrl, colour: matched?.colour,
    paymentMode: payment === "Cash" || payment === "UPI" ? payment : undefined,
    article: row.article_number || matched?.article || "",
    nickname: matched?.nickname || "",
    size: String(row.size || ""),
    quantity: Number(row.quantity || 1),
    price: Number(row.selling_price || 0),
    date: row.created_at ? new Date(row.created_at).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }) : "",
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export function createEmptySizeMap(): Record<string, number> {
  return Object.fromEntries(ALL_SIZES.map((s) => [s, 0]));
}

export function isSameLocalDay(isoDate: string): boolean {
  const d = new Date(isoDate);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}
