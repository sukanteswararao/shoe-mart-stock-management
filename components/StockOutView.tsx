"use client";

import { useRef, useState } from "react";
import {
  Camera,
  Package,
  ShoppingBag,
  Undo2,
  Upload,
} from "lucide-react";
import { CameraScanner } from "./CameraScanner";
import {
  findMatchingProduct,
  formatINR,
  getAvailableForSize,
  getAvailableSizes,
  getProductDisplayName,
  normalizeSize,
} from "@/lib/inventory";
import { parseBarcodePayload, playScanFeedback } from "@/lib/labelParser";
import { extractProductFromImage } from "@/lib/scanner";
import { Product, RecentDeduction } from "@/lib/types";

type StockOutViewProps = {
  products: Product[];
  recentDeductions: RecentDeduction[];
  soldTodayCount: number;
  search: string;
  onDeductSale: (product: Product, size: string, qty?: number) => Promise<RecentDeduction | null>;
  onUndoDeduction: (deduction: RecentDeduction) => Promise<void>;
  onToast: (msg: string) => void;
};

export function StockOutView({
  products,
  recentDeductions,
  soldTodayCount,
  search,
  onDeductSale,
  onUndoDeduction,
  onToast,
}: StockOutViewProps) {
  const [cameraActive, setCameraActive] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const [overlayPrimary, setOverlayPrimary] = useState("");
  const [overlaySecondary, setOverlaySecondary] = useState("");
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);
  const [lastDeduction, setLastDeduction] = useState<RecentDeduction | null>(null);
  const [manualQuery, setManualQuery] = useState("");

  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  async function attemptAutoDeduct(query: {
    barcode?: string;
    article?: string;
    company?: string;
    model?: string;
    size?: string;
  }) {
    const matched = findMatchingProduct(products, query);
    if (!matched) {
      playScanFeedback("error");
      setOverlayPrimary("NOT FOUND");
      setOverlaySecondary(query.article || "");
      setScanStatus("No matching article found in stock. Try picking manually below.");
      onToast("No matching item found in stock.");
      return;
    }

    const parsedSize = normalizeSize(query.size);
    const availSizes = getAvailableSizes(matched);

    // If exact size found -> auto-deduct 1 immediately!
    if (parsedSize && getAvailableForSize(matched, parsedSize) > 0) {
      const rec = await onDeductSale(matched, parsedSize, 1);
      if (rec) {
        playScanFeedback("out");
        setLastDeduction(rec);
        setPendingProduct(null);
        setOverlayPrimary(`MATCHED ${matched.article}`);
        setOverlaySecondary(`SIZE ${parsedSize}`);
        setScanStatus(`Deducted 1 pair of ${matched.article} (Size ${parsedSize}).`);
      }
      return;
    }

    // If only 1 size is available in stock, deduct that directly!
    if (!parsedSize && availSizes.length === 1) {
      const onlySize = availSizes[0];
      const rec = await onDeductSale(matched, onlySize, 1);
      if (rec) {
        playScanFeedback("out");
        setLastDeduction(rec);
        setPendingProduct(null);
        setOverlayPrimary(`MATCHED ${matched.article}`);
        setOverlaySecondary(`SIZE ${onlySize}`);
      }
      return;
    }

    // Otherwise prompt user to tap which size was sold
    setPendingProduct(matched);
    setOverlayPrimary(`MATCHED ${matched.article}`);
    setOverlaySecondary("PICK SIZE");
    setScanStatus(
      availSizes.length > 0
        ? `Tap the sold size for ${matched.article} below.`
        : `${matched.article} is currently out of stock.`
    );
    playScanFeedback(availSizes.length > 0 ? "in" : "error");
  }

  async function handleBarcodeDetected(rawCode: string) {
    const parsed = parseBarcodePayload(rawCode);
    await attemptAutoDeduct({
      barcode: parsed.barcode,
      article: parsed.article,
      company: parsed.company,
      model: parsed.model,
      size: parsed.size,
    });
  }

  async function handleCaptureOrUpload(file: File | Blob) {
    setScanning(true);
    setScanStatus("Matching label to stock...");
    try {
      const parsed = await extractProductFromImage(
        file,
        { itemType: "Box", qualityTier: "Company" },
        (s) => setScanStatus(s)
      );
      await attemptAutoDeduct({
        barcode: parsed.barcode,
        article: parsed.article,
        company: parsed.company,
        model: parsed.model,
        size: parsed.size,
      });
    } catch {
      playScanFeedback("error");
      setScanStatus("Could not read label clearly. Try manual quick sale below.");
    } finally {
      setScanning(false);
    }
  }

  async function handleTapSizeSale(product: Product, size: string) {
    const rec = await onDeductSale(product, size, 1);
    if (rec) {
      playScanFeedback("out");
      setLastDeduction(rec);
      setPendingProduct(null);
      setOverlayPrimary(`MATCHED ${product.article}`);
      setOverlaySecondary(`SIZE ${size}`);
    }
  }

  const effectiveQuery = (manualQuery || search).trim().toLowerCase();
  const quickList = products.filter((p) => {
    if (!effectiveQuery) return getAvailableSizes(p).length > 0;
    return [p.article, p.company, p.model, p.nickname, p.colour, ...(p.barcodes || [])]
      .join(" ")
      .toLowerCase()
      .includes(effectiveQuery);
  });

  return (
    <section className="space-y-4">
      {/* Counter Sale Mode Strip */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F1C7C1] bg-[#FFEDEA] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#400100]">
          <ShoppingBag className="h-4 w-4 shrink-0 text-[#B83B2A]" />
          <span>Counter Sale Mode · Auto-deducts 1 unit</span>
        </div>
        <span className="tabular-nums shrink-0 text-xs font-extrabold text-[#B83B2A]">
          {soldTodayCount} sold today
        </span>
      </div>

      {/* Camera / Upload Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCameraActive((v) => !v)}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-3.5 text-xs font-bold transition-colors ${
            cameraActive
              ? "border-[#B83B2A] bg-[#B83B2A] text-white"
              : "border-[#E5E2DC] bg-white text-[#1C1B19] hover:bg-[#F6F0E6]"
          }`}
        >
          <Camera className="h-4 w-4" />
          Live Camera
        </button>

        <button
          type="button"
          onClick={() => uploadInputRef.current?.click()}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#E5E2DC] bg-white px-3.5 text-xs font-bold text-[#1C1B19] hover:bg-[#F6F0E6]"
        >
          <Upload className="h-4 w-4" />
          Upload Photo
        </button>
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleCaptureOrUpload(file);
            e.target.value = "";
          }}
        />
      </div>

      {/* Terracotta Live Scanner */}
      <CameraScanner
        mode="out"
        active={cameraActive}
        continuous={true}
        busy={scanning}
        statusText={scanStatus}
        overlayPrimary={overlayPrimary}
        overlaySecondary={overlaySecondary}
        actionLabel="Scan Sale"
        hintText="Scan sold box or loose cover sticker"
        onBarcodeDetected={handleBarcodeDetected}
        onCaptureFrame={handleCaptureOrUpload}
        onError={(msg) => setScanStatus(msg)}
      />

      {/* Pending Size Picker (when article matched without size) */}
      {pendingProduct && (
        <div className="ledger-card space-y-3 rounded-xl border-[#B83B2A]/40 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-mono-code text-xs font-bold text-[#B83B2A]">
                MATCHED {pendingProduct.article}
              </p>
              <p className="text-sm font-bold text-[#1C1B19]">
                {getProductDisplayName(pendingProduct)}
              </p>
              {pendingProduct.nickname && (
                <p className="text-xs text-[#6B6860]">{pendingProduct.nickname}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPendingProduct(null)}
              className="text-xs font-semibold text-[#6B6860] hover:text-[#1C1B19]"
            >
              Close
            </button>
          </div>

          <p className="text-xs font-semibold text-[#49473F]">Tap the sold size (-1):</p>
          <div className="flex flex-wrap gap-2">
            {getAvailableSizes(pendingProduct).length === 0 ? (
              <p className="text-xs font-semibold text-[#B83B2A]">No available stock left.</p>
            ) : (
              getAvailableSizes(pendingProduct).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => handleTapSizeSale(pendingProduct, s)}
                  className="tabular-nums min-h-[42px] rounded-lg border border-[#F1C7C1] bg-[#FFEDEA] px-3.5 text-xs font-bold text-[#400100] hover:bg-[#B83B2A] hover:text-white"
                >
                  Size {s} ({getAvailableForSize(pendingProduct, s)} left)
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* -1 Sold · Deducted Confirmation Card */}
      {lastDeduction && (
        <div className="ledger-card space-y-3 rounded-xl border-[#F1C7C1] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-md bg-[#FFEDEA] px-2 py-0.5 text-[11px] font-bold text-[#B83B2A]">
              -1 Sold · Deducted
            </span>
            <span className="text-[11px] font-medium text-[#6B6860]">Just now</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#F7F6F2]">
              {lastDeduction.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={lastDeduction.photoUrl}
                  alt={lastDeduction.productName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#CBC6BC]">
                  <Package className="h-5 w-5" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="font-mono-code text-xs font-bold text-[#1C1B19]">
                {lastDeduction.article} · Size {lastDeduction.size}
              </p>
              <p className="truncate text-sm font-bold text-[#1C1B19]">
                {lastDeduction.productName}
              </p>
              <p className="tabular-nums truncate text-[11px] text-[#6B6860]">
                {lastDeduction.nickname ? `${lastDeduction.nickname} · ` : ""}
                Size {lastDeduction.size} left: {lastDeduction.prevAvailable} →{" "}
                <strong className="text-[#1C1B19]">{lastDeduction.newAvailable}</strong>
              </p>
            </div>

            <p className="tabular-nums shrink-0 text-sm font-extrabold text-[#1C1B19]">
              {formatINR(lastDeduction.price)}
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                const prod = products.find((p) => p.id === lastDeduction.productId);
                if (!prod) return;
                const rec = await onDeductSale(prod, lastDeduction.size, 1);
                if (rec) {
                  playScanFeedback("out");
                  setLastDeduction(rec);
                }
              }}
              className="min-h-[44px] flex-1 rounded-lg bg-[#B83B2A] px-4 text-xs font-bold text-white hover:bg-[#992F20]"
            >
              Deduct Another (-1)
            </button>
            <button
              type="button"
              onClick={async () => {
                await onUndoDeduction(lastDeduction);
                setLastDeduction(null);
              }}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DC] bg-white px-4 text-xs font-bold text-[#1C1B19] hover:bg-[#F7F6F2]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
          </div>
        </div>
      )}

      {/* Recent Deductions Today */}
      {recentDeductions.length > 0 && (
        <div className="space-y-2">
          <h3 className="px-0.5 text-[11px] font-bold tracking-wider text-[#6B6860] uppercase">
            Recent Deductions Today
          </h3>
          <div className="ledger-card divide-y divide-[#E5E2DC] overflow-hidden rounded-xl">
            {recentDeductions.slice(0, 8).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-mono-code text-xs font-bold text-[#1C1B19]">
                    {item.article} · Size {item.size}
                  </p>
                  <p className="truncate text-[11px] text-[#6B6860]">
                    {item.productName} · {item.timestamp}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="text-xs font-extrabold text-[#B83B2A]">-{item.quantity}</p>
                  <p className="text-[11px] text-[#6B6860]">{formatINR(item.price * item.quantity)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Quick Sale Picker */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h3 className="text-[11px] font-bold tracking-wider text-[#6B6860] uppercase">
            Quick Tap Sale (Manual Fallback)
          </h3>
        </div>
        <input
          type="text"
          value={manualQuery}
          onChange={(e) => setManualQuery(e.target.value)}
          placeholder="Filter article #, brand, or nickname..."
          className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-white px-3 text-xs font-medium text-[#1C1B19] focus:border-[#B83B2A] focus:outline-none"
        />

        {quickList.length === 0 ? (
          <p className="ledger-card rounded-xl px-4 py-6 text-center text-xs text-[#6B6860]">
            No matching in-stock items found.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {quickList.slice(0, 12).map((p) => {
              const sizes = getAvailableSizes(p);
              return (
                <div key={p.id} className="ledger-card space-y-2 rounded-xl p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono-code text-xs font-bold text-[#1C1B19]">
                        {p.article}
                      </span>
                      <p className="truncate text-xs font-bold text-[#1C1B19]">
                        {getProductDisplayName(p)}
                      </p>
                      {p.nickname && (
                        <p className="truncate text-[11px] text-[#6B6860]">{p.nickname}</p>
                      )}
                    </div>
                    <span className="tabular-nums shrink-0 text-xs font-extrabold text-[#1C1B19]">
                      {formatINR(p.sellingPrice)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {sizes.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleTapSizeSale(p, s)}
                        className="tabular-nums min-h-[34px] rounded-md border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-[11.5px] font-bold text-[#1C1B19] transition-colors hover:border-[#B83B2A] hover:bg-[#FFEDEA] hover:text-[#B83B2A]"
                      >
                        {s}: {getAvailableForSize(p, s)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
