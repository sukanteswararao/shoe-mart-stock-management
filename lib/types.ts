export const SIZE_GROUPS = {
  CHILDRENS: ["M1", "M2", "M3", "M4", "M5"],
  KIDS: ["K5", "K6", "K7", "K8", "K9", "K10", "K11", "K12", "K13"],
  ADULT: ["5", "6", "7", "8", "9", "10", "11", "12", "13", "14"],
} as const;

export const ALL_SIZES: string[] = [
  ...SIZE_GROUPS.CHILDRENS,
  ...SIZE_GROUPS.KIDS,
  ...SIZE_GROUPS.ADULT,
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

export type ProductMeta = {
  nickname?: string;
  mrp?: number;
  itemType?: ItemType;
  qualityTier?: QualityTier;
  barcodes?: string[];
  lastScannedAt?: string;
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
  lastScannedAt?: string;
};

export type Sale = {
  id: string;
  productId?: string;
  productName: string;
  article: string;
  nickname?: string;
  size: string;
  quantity: number;
  price: number;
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
  purchasePrice?: number;
  sellingPrice?: number;
  colour?: string;
  category?: string;
  itemType?: ItemType;
  qualityTier?: QualityTier;
  nickname?: string;
  rawText?: string;
  source: "barcode" | "ocr" | "ai" | "matched";
  matchedProductId?: string;
  confidence: "high" | "medium" | "low";
  photoFile?: File | null;
  photoPreview?: string;
};

export type RecentDeduction = {
  id: string;
  saleId?: string;
  productId: string;
  productName: string;
  article: string;
  nickname?: string;
  size: string;
  quantity: number;
  price: number;
  prevAvailable: number;
  newAvailable: number;
  photoUrl?: string;
  timestamp: string;
};

export type GroupedUpdateBanner = {
  productId: string;
  article: string;
  productName: string;
  size: string;
  addedQty: number;
  isNewProduct: boolean;
  sizeSnapshot: Array<{ size: string; available: number; isChanged: boolean }>;
  timestamp: string;
};
