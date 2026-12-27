"use client";

import { useState } from "react";
import {
  Check,
  FileSpreadsheet,
  Package,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  formatINR,
  getActiveSizes,
  getAvailableForSize,
  getProductAvailable,
  getProductDisplayName,
  getProductStatus,
} from "@/lib/inventory";
import { exportInventoryCSV } from "@/lib/whatsapp";
import { LedgerFilter, Product } from "@/lib/types";

type LedgerViewProps = {
  products: Product[];
  search: string;
  filter: LedgerFilter;
  onFilterChange: (filter: LedgerFilter) => void;
  onInlineUpdate: (
    product: Product,
    patch: { nickname?: string; sellingPrice?: number }
  ) => Promise<void>;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onQuickAddStock: () => void;
};

const FILTER_OPTIONS: Array<{ id: LedgerFilter; label: string }> = [
  { id: "All", label: "All" },
  { id: "Box", label: "Box Items" },
  { id: "Loose", label: "Loose Items" },
  { id: "Company", label: "Company Items" },
  { id: "Normal", label: "Normal Items" },
  { id: "Low Stock", label: "Low Stock" },
];

export function LedgerView({
  products,
  search,
  filter,
  onFilterChange,
  onInlineUpdate,
  onEdit,
  onDelete,
  onQuickAddStock,
}: LedgerViewProps) {
  const q = search.trim().toLowerCase();

  const filtered = products.filter((p) => {
    if (filter === "Box" && p.itemType !== "Box") return false;
    if (filter === "Loose" && p.itemType !== "Loose") return false;
    if (filter === "Company" && p.qualityTier !== "Company") return false;
    if (filter === "Normal" && p.qualityTier !== "Normal") return false;
    if (filter === "Low Stock" && getProductStatus(p) === "In Stock") return false;

    if (!q) return true;
    return [
      p.article,
      p.company,
      p.brand,
      p.model,
      p.nickname,
      p.category,
      p.colour,
      p.itemType,
      p.qualityTier,
      ...(p.barcodes || []),
    ]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  const totalPairs = filtered.reduce((sum, p) => sum + getProductAvailable(p), 0);
  const lowStockCount = products.filter((p) => getProductStatus(p) !== "In Stock").length;

  return (
    <section className="space-y-3.5">
      {/* Category filter chips */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onFilterChange(opt.id)}
              className={`min-h-[36px] shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-[#1C1B19] bg-[#1C1B19] text-white"
                  : "border-[#E5E2DC] bg-white text-[#49473F] hover:bg-[#F6F0E6]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-xs font-medium text-[#6B6860] tabular-nums">
          <span className="font-bold text-[#1C1B19]">{filtered.length}</span>{" "}
          {filtered.length === 1 ? "article" : "articles"} grouped ·{" "}
          <span className="font-bold text-[#1C1B19]">{totalPairs}</span> pairs in stock
        </p>

        <div className="flex items-center gap-2">
          {lowStockCount > 0 && (
            <button
              type="button"
              onClick={() => onFilterChange(filter === "Low Stock" ? "All" : "Low Stock")}
              className="rounded-md bg-[#FFEDE3] px-2.5 py-1 text-[11px] font-bold text-[#4D2600] tabular-nums hover:bg-[#FFE0CF]"
            >
              {lowStockCount} Low Stock
            </button>
          )}
          {products.length > 0 && (
            <button
              type="button"
              onClick={() => exportInventoryCSV(products)}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#49473F] hover:bg-[#F6F0E6]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1B6B46]" />
              CSV
            </button>
          )}
        </div>
      </div>

      {/* Grouped Single-Row Product Cards */}
      {filtered.length === 0 ? (
        <div className="ledger-card flex flex-col items-center justify-center rounded-xl px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F6F0E6] text-[#6B6860]">
            <Package className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-[#1C1B19]">
            {products.length === 0 ? "Your ledger is empty" : "No matching articles found"}
          </p>
          <p className="mt-1 max-w-xs text-xs text-[#6B6860]">
            {products.length === 0
              ? "Scan a shoe box barcode or upload a label photo in Stock In to populate inventory automatically."
              : "Try clearing your search or switching category filters."}
          </p>
          {products.length === 0 && (
            <button
              type="button"
              onClick={onQuickAddStock}
              className="mt-4 min-h-[42px] rounded-lg bg-[#1B6B46] px-4 text-xs font-bold text-white hover:bg-[#145537]"
            >
              Go to Stock In
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((product) => (
            <LedgerProductCard
              key={product.id}
              product={product}
              onInlineUpdate={onInlineUpdate}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function LedgerProductCard({
  product,
  onInlineUpdate,
  onEdit,
  onDelete,
}: {
  product: Product;
  onInlineUpdate: (
    product: Product,
    patch: { nickname?: string; sellingPrice?: number }
  ) => Promise<void>;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
}) {
  const [nicknameDraft, setNicknameDraft] = useState(product.nickname || "");
  const [priceDraft, setPriceDraft] = useState(String(product.sellingPrice || 0));
  const [savedField, setSavedField] = useState<"nickname" | "price" | null>(null);

  // Keep local drafts synced when server reloads different product data
  const [prevPropNick, setPrevPropNick] = useState(product.nickname || "");
  const [prevPropPrice, setPrevPropPrice] = useState(String(product.sellingPrice || 0));

  if ((product.nickname || "") !== prevPropNick) {
    setPrevPropNick(product.nickname || "");
    setNicknameDraft(product.nickname || "");
  }
  if (String(product.sellingPrice || 0) !== prevPropPrice) {
    setPrevPropPrice(String(product.sellingPrice || 0));
    setPriceDraft(String(product.sellingPrice || 0));
  }

  const available = getProductAvailable(product);
  const status = getProductStatus(product);
  const activeSizes = getActiveSizes(product);
  const displayName = getProductDisplayName(product);

  async function saveNickname() {
    const trimmed = nicknameDraft.trim();
    if (trimmed === (product.nickname || "").trim()) return;
    await onInlineUpdate(product, { nickname: trimmed });
    setSavedField("nickname");
    setTimeout(() => setSavedField((f) => (f === "nickname" ? null : f)), 1500);
  }

  async function saveSellingPrice() {
    const nextPrice = Number(priceDraft);
    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      setPriceDraft(String(product.sellingPrice || 0));
      return;
    }
    if (nextPrice === Number(product.sellingPrice || 0)) return;
    await onInlineUpdate(product, { sellingPrice: nextPrice });
    setSavedField("price");
    setTimeout(() => setSavedField((f) => (f === "price" ? null : f)), 1500);
  }

  return (
    <article className="ledger-card rounded-xl p-3.5 transition-colors hover:border-[#CBC6BC]">
      <div className="flex gap-3">
        {/* Product Photo */}
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#F7F6F2]">
          {product.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.photoUrl}
              alt={displayName}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#CBC6BC]">
              <Package className="h-6 w-6" />
            </div>
          )}
        </div>

        {/* Main Content */}
        <div className="min-w-0 flex-1 space-y-2">
          {/* Top metadata row */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono-code text-xs font-bold text-[#1C1B19]">
                {product.article || "NO-ART"}
              </span>
              <span className="rounded-md border border-[#E5E2DC] bg-[#F7F6F2] px-1.5 py-0.5 text-[10px] font-semibold text-[#49473F]">
                {product.itemType}
              </span>
              {status === "Low Stock" ? (
                <span className="rounded-md bg-[#FFEDE3] px-1.5 py-0.5 text-[10px] font-bold text-[#4D2600]">
                  Low Stock
                </span>
              ) : status === "Out of Stock" ? (
                <span className="rounded-md bg-[#FFEDEA] px-1.5 py-0.5 text-[10px] font-bold text-[#B83B2A]">
                  Out
                </span>
              ) : (
                <span className="rounded-md border border-[#E5E2DC] bg-[#F6F0E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#49473F]">
                  {product.qualityTier}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <p className="tabular-nums text-sm font-extrabold text-[#1C1B19]">
                {available} <span className="text-[11px] font-medium text-[#6B6860]">pcs</span>
              </p>
              <button
                type="button"
                onClick={() => onEdit(product)}
                aria-label={`Edit ${product.article}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#6B6860] hover:bg-[#F7F6F2] hover:text-[#1C1B19]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(product)}
                aria-label={`Delete ${product.article}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#6B6860] hover:bg-[#FFEDEA] hover:text-[#B83B2A]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Official Product Name */}
          <div>
            <h3 className="truncate text-[14.5px] leading-snug font-bold text-[#1C1B19]">
              {displayName}
            </h3>
            {product.colour && (
              <p className="text-[11px] font-medium text-[#6B6860]">
                {product.category} · {product.colour}
              </p>
            )}
          </div>

          {/* Inline Editable Nickname / Memory Label */}
          <div className="relative">
            <input
              type="text"
              value={nicknameDraft}
              onChange={(e) => setNicknameDraft(e.target.value)}
              onBlur={saveNickname}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              placeholder="Add nickname / memory label..."
              className="min-h-[34px] w-full rounded-md border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 pr-7 text-xs font-medium text-[#49473F] placeholder:text-[#6B6860]/65 focus:border-[#1B6B46] focus:bg-white focus:outline-none"
            />
            {savedField === "nickname" && (
              <Check className="absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[#1B6B46]" />
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Grouped Size Pills + Dual Pricing (MRP & Editable Selling Price) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2DC]/70 pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {activeSizes.length === 0 ? (
            <span className="text-[11px] text-[#6B6860]">No sizes added yet</span>
          ) : (
            activeSizes.map((size) => {
              const qty = getAvailableForSize(product, size);
              const badgeStyle =
                qty === 0
                  ? "border-[#F1C7C1] bg-[#FFEDEA] text-[#B83B2A] line-through opacity-75"
                  : qty === 1
                  ? "border-[#F2D1B8] bg-[#FFEDE3] text-[#4D2600]"
                  : "border-[#E5E2DC] bg-[#F7F6F2] text-[#1C1B19]";
              return (
                <span
                  key={size}
                  className={`tabular-nums rounded-md border px-2 py-1 text-[11.5px] font-bold ${badgeStyle}`}
                >
                  {size}: {qty}
                </span>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-2">
          {product.itemType === "Loose" ? (
            <span className="text-[11px] font-semibold text-[#6B6860]">
              {product.purchasePrice > 0 ? `Rate ${formatINR(product.purchasePrice)}` : "Rate"}
            </span>
          ) : product.mrp > 0 ? (
            <span className="tabular-nums text-[11.5px] font-medium text-[#6B6860] line-through">
              MRP {formatINR(product.mrp)}
            </span>
          ) : null}

          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-2 text-xs font-bold text-[#6B6860]">
              ₹
            </span>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={priceDraft}
              onChange={(e) => setPriceDraft(e.target.value)}
              onBlur={saveSellingPrice}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              aria-label={`Selling price for ${product.article}`}
              className="tabular-nums min-h-[34px] w-[86px] rounded-md border border-[#E5E2DC] bg-white pr-2 pl-5 text-xs font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:outline-none"
            />
            {savedField === "price" && (
              <Check className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 rounded-full bg-[#1B6B46] p-0.5 text-white" />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
