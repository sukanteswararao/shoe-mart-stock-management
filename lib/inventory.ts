import { ALL_SIZES, ItemType, Product, ProductMeta, QualityTier, Sale } from "./types";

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
  const cleaned = raw.trim().toUpperCase().replace(/^(SIZE|SZ|UK|IND|NO)[.:\s-]*/i, "");
  if (ALL_SIZES.includes(cleaned)) return cleaned;
  const numeric = cleaned.match(/^(M[1-5]|K(?:[5-9]|1[0-3])|1[0-4]|[5-9])$/);
  if (numeric && ALL_SIZES.includes(numeric[1])) return numeric[1];
  return cleaned;
}

export function getAvailableForSize(p: Product, size: string): number {
  return Math.max(0, (p.stock[size] || 0) - (p.sold[size] || 0));
}

export function getProductTotalStock(p: Product): number {
  return ALL_SIZES.reduce((sum, size) => sum + (p.stock[size] || 0), 0);
}

export function getProductTotalSold(p: Product): number {
  return ALL_SIZES.reduce((sum, size) => sum + (p.sold[size] || 0), 0);
}

export function getProductAvailable(p: Product): number {
  return ALL_SIZES.reduce(
    (sum, size) => sum + Math.max(0, (p.stock[size] || 0) - (p.sold[size] || 0)),
    0
  );
}

export function getActiveSizes(p: Product): string[] {
  return ALL_SIZES.filter((size) => (p.stock[size] || 0) > 0 || (p.sold[size] || 0) > 0);
}

export function getAvailableSizes(p: Product): string[] {
  return ALL_SIZES.filter((size) => getAvailableForSize(p, size) > 0);
}

export function getProductStatus(p: Product): "In Stock" | "Low Stock" | "Out of Stock" {
  const avail = getProductAvailable(p);
  if (avail === 0) return "Out of Stock";
  const active = getActiveSizes(p);
  const hasLowSize = active.some((s) => {
    const a = getAvailableForSize(p, s);
    return a > 0 && a <= 1;
  });
  if (avail <= 4 || hasLowSize) return "Low Stock";
  return "In Stock";
}

export function getProductDisplayName(p: Product): string {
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
  query: { barcode?: string; article?: string; company?: string; brand?: string }
): Product | undefined {
  const code = normalizeBarcode(query.barcode || "");
  if (code) {
    const hits = products.filter(p => p.barcodes.some(b => normalizeBarcode(b) === code));
    if (hits.length) return hits.length === 1 ? hits[0] : undefined;
  }
  const article = normalizeArticleKey(query.article || (/^[a-z0-9-]+$/i.test(code) ? code : ""));
  if (!article) return;
  const brand = normalizeBrandKey(query.brand || query.company || "");
  const hits = products.filter(p =>
    normalizeArticleKey(p.article) === article &&
    (!brand || normalizeBrandKey(p.brand || p.company) === brand ||
      (!query.brand && normalizeBrandKey(p.company) === brand))
  );
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * Serialize stock, sold, and extended metadata inside the existing `sizes_stock` JSONB
 * column so all new features persist immediately without breaking existing Supabase tables.
 */
export function buildSizesStockPayload(product: {
  stock: Record<string, number>;
  sold: Record<string, number>;
  nickname?: string;
  mrp?: number;
  itemType?: ItemType;
  qualityTier?: QualityTier;
  barcodes?: string[];
  lastScannedAt?: string;
  boxDetails?: ProductMeta["boxDetails"];
  barcodeSizes?: Record<string, string>;
  revision?: string;
  costs?: ProductMeta['costs'];
}) {
  const meta: ProductMeta = {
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
    itemType: (meta.itemType ?? row?.item_type ?? "Box") as ItemType,
    qualityTier: (meta.qualityTier ?? row?.quality_tier ?? "Company") as QualityTier,
    barcodes: Array.isArray(meta.barcodes) ? meta.barcodes : [],
    stock: sizesData.stock || {},
    sold: sizesData.sold || {},
    photoUrl: row.photo_url || "",
    createdAt: row.created_at,
    boxDetails: meta.boxDetails || {},
    barcodeSizes: meta.barcodeSizes || {},
    costs: meta.costs,
    revision: meta.revision,
    lastScannedAt: meta.lastScannedAt,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapDbSale(row: any, productsById?: Map<string, Product>): Sale {
  const matched = row.product_id ? productsById?.get(String(row.product_id)) : undefined;
  const recorded = matched?.costs?.findLast(c => Date.parse(c.from) <= Date.parse(row.created_at));
  return {
    unitCost: recorded?.value ?? matched?.purchasePrice,
    estimatedCost: !recorded,
    id: String(row.id),
    productId: row.product_id ? String(row.product_id) : undefined,
    productName: row.product_name || matched?.model || "Footwear Item",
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
