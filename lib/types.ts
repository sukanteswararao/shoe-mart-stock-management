export const SIZE_GROUPS = {
  CHILDRENS: ["M1", "M2", "M3", "M4", "M5"],
  KIDS: ["K5", "K6", "K7", "K8", "K9", "K10", "K11", "K12", "K13"],
  ADULT: ["5", "6", "7", "8", "9", "10", "11", "12", "13", "14"],
} as const;

export const ALL_SIZES: string[] = [
  ...SIZE_GROUPS.CHILDRENS,
  ...SIZE_GROUPS.KIDS,
  "1", "2", "3", "4", ...SIZE_GROUPS.ADULT,
];

export const FOOTWEAR_CATEGORIES = [
  "Slippers",
  "Sandals",
  "Shoes",
  "Loafers",
  "Clogs",
  "Kids Footwear",
  "Other",
] as const;

export type ItemType = "Box" | "Loose";
export type QualityTier = "Company" | "Normal";

export type PaymentMode = "Cash" | "UPI";
export type InventoryItem = {
  id: string;
  itemType: "box" | "loose";
  photoUrl?: string;
  company: string;
  articleNumber: string;
  customModelName: string;
  color: string;
  mrp: number;
  sizes: Record<string, number>;
  updatedAt?: string;
};

export type ProductMeta = {
  updatedAt?: string;
  groupKey?: string;
  nickname?: string;
  mrp?: number;
  itemType?: ItemType;
  qualityTier?: QualityTier;
  barcodes?: string[];
  lastScannedAt?: string;
  revision?: string;
  costs?: { from: string; value: number }[];
  boxDetails?: Record<string, { colour: string; mrp: number }>;
  barcodeSizes?: Record<string, string>;
  sizeOptions?: string[];
  gstRate?: number;
};

export type Product = {
  id: string;
  company: string;
  brand: string;
  model: string;
  article: string;
  category: string;
  colour: string;
  purchasePrice: number;
  mrp: number;
  sellingPrice: number;
  nickname: string;
  itemType: ItemType;
  qualityTier: QualityTier;
  barcodes: string[];
  stock: Record<string, number>;
  sold: Record<string, number>;
  photoUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  lastScannedAt?: string;
  revision?: string;
  costs?: { from: string; value: number }[];
  boxDetails?: Record<string, { colour: string; mrp: number }>;
  barcodeSizes?: Record<string, string>;
  sizeOptions?: string[];
  gstRate?: number;
};

export type Sale = {
  paymentMode?: PaymentMode;
  photoUrl?: string;
  colour?: string;
  id: string;
  orderId?: string;
  productId?: string;
  productName: string;
  article: string;
  nickname?: string;
  size: string;
  quantity: number;
  price: number;
  unitCost?: number;
  estimatedCost?: boolean;
  date: string;
  createdAt: string;
};

export type AppTab = "Ledger" | "Stock In" | "Stock Out" | "Sales";

export type LedgerFilter = "All" | "Box" | "Loose" | "Company" | "Normal" | "Low Stock";

export type ScannedLabel = {
  barcode?: string;
  company?: string;
  brand?: string;
  model?: string;
  article?: string;
  size?: string;
  mrp?: number;
  mrpText?: string;
  mrpSymbolVerified?: boolean;
  articleSizeSeparated?: boolean;
  purchasePrice?: number;
  sellingPrice?: number;
  colour?: string;
  category?: string;
  itemType?: ItemType;
  qualityTier?: QualityTier;
  nickname?: string;
  rawText?: string;
  sizeOptions?: string[];
  source: "barcode" | "ocr" | "ai" | "matched";
  matchedProductId?: string;
  confidence: "high" | "medium" | "low";
  photoFile?: File | null;
  photoPreview?: string;
};
