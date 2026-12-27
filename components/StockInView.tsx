"use client";

import { useRef, useState } from "react";
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Minus,
  Package,
  Plus,
  Upload,
} from "lucide-react";
import { CameraScanner } from "./CameraScanner";
import {
  createEmptySizeMap,
  findMatchingProduct,
  formatINR,
  getProductDisplayName,
  normalizeSize,
} from "@/lib/inventory";
import { parseBarcodePayload, playScanFeedback } from "@/lib/labelParser";
import { extractProductFromImage } from "@/lib/scanner";
import {
  ALL_SIZES,
  FOOTWEAR_CATEGORIES,
  GroupedUpdateBanner,
  ItemType,
  Product,
  QualityTier,
  ScannedLabel,
  SIZE_GROUPS,
} from "@/lib/types";

type StockInPayload = {
  matchedProduct?: Product;
  barcode?: string;
  company: string;
  brand: string;
  model: string;
  article: string;
  category: string;
  colour: string;
  itemType: ItemType;
  qualityTier: QualityTier;
  mrp: number;
  purchasePrice: number;
  sellingPrice: number;
  nickname: string;
  size: string;
  quantity: number;
  photoFile?: File | Blob | null;
  existingPhotoUrl?: string;
};

type StockInViewProps = {
  products: Product[];
  editingProduct: Product | null;
  onCancelEdit: () => void;
  onQuickStockIn: (payload: StockInPayload) => Promise<GroupedUpdateBanner | null>;
  onSaveFullProduct: (params: {
    editId: string | null;
    company: string;
    brand: string;
    model: string;
    article: string;
    category: string;
    colour: string;
    itemType: ItemType;
    qualityTier: QualityTier;
    mrp: number;
    purchasePrice: number;
    sellingPrice: number;
    nickname: string;
    barcodes: string[];
    stock: Record<string, number>;
    photoFile?: File | Blob | null;
    existingPhotoUrl?: string;
  }) => Promise<boolean>;
  onToast: (msg: string) => void;
};

export function StockInView({
  products,
  editingProduct,
  onCancelEdit,
  onQuickStockIn,
  onSaveFullProduct,
  onToast,
}: StockInViewProps) {
  const [itemType, setItemType] = useState<ItemType>("Box");
  const [qualityTier, setQualityTier] = useState<QualityTier>("Company");
  const [cameraActive, setCameraActive] = useState(true);
  const [continuous, setContinuous] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const [overlayPrimary, setOverlayPrimary] = useState("");
  const [overlaySecondary, setOverlaySecondary] = useState("");

  // Detected Item review state
  const [detected, setDetected] = useState<ScannedLabel | null>(null);
  const [detCompany, setDetCompany] = useState("");
  const [detModel, setDetModel] = useState("");
  const [detArticle, setDetArticle] = useState("");
  const [detSize, setDetSize] = useState("7");
  const [detQty, setDetQty] = useState(1);
  const [detMrp, setDetMrp] = useState("");
  const [detPurchasePrice, setDetPurchasePrice] = useState("");
  const [detSellingPrice, setDetSellingPrice] = useState("");
  const [detNickname, setDetNickname] = useState("");
  const [detColour, setDetColour] = useState("");
  const [detCategory, setDetCategory] = useState("Slippers");
  const [detPhotoBlob, setDetPhotoBlob] = useState<File | Blob | null>(null);
  const [detPhotoPreview, setDetPhotoPreview] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [groupedBanner, setGroupedBanner] = useState<GroupedUpdateBanner | null>(null);

  // Manual full matrix drawer state
  const [manualOpen, setManualOpen] = useState(false);
  const [sizeTab, setSizeTab] = useState<"ADULT" | "KIDS" | "CHILDRENS" | "ALL">("ADULT");
  const [mCompany, setMCompany] = useState("");
  const [mBrand, setMBrand] = useState("");
  const [mModel, setMModel] = useState("");
  const [mArticle, setMArticle] = useState("");
  const [mCategory, setMCategory] = useState("Slippers");
  const [mColour, setMColour] = useState("");
  const [mItemType, setMItemType] = useState<ItemType>("Box");
  const [mQualityTier, setMQualityTier] = useState<QualityTier>("Company");
  const [mMrp, setMMrp] = useState("");
  const [mPurchase, setMPurchase] = useState("");
  const [mSelling, setMSelling] = useState("");
  const [mNickname, setMNickname] = useState("");
  const [mBarcodes, setMBarcodes] = useState("");
  const [mStock, setMStock] = useState<Record<string, string>>(
    Object.fromEntries(ALL_SIZES.map((s) => [s, "0"]))
  );
  const [mPhotoFile, setMPhotoFile] = useState<File | null>(null);
  const [mPhotoPreview, setMPhotoPreview] = useState("");
  const [mSaving, setMSaving] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const manualPhotoRef = useRef<HTMLInputElement | null>(null);

  // Sync manual form when user clicks Edit on a Ledger card (render-time state derivation)
  const [prevEditId, setPrevEditId] = useState<string | null>(null);
  const currentEditId = editingProduct?.id || null;
  if (currentEditId !== prevEditId) {
    setPrevEditId(currentEditId);
    if (editingProduct) {
      setManualOpen(true);
      setCameraActive(false);
      setMCompany(editingProduct.company);
      setMBrand(editingProduct.brand);
      setMModel(editingProduct.model);
      setMArticle(editingProduct.article);
      setMCategory(editingProduct.category || "Slippers");
      setMColour(editingProduct.colour || "");
      setMItemType(editingProduct.itemType || "Box");
      setMQualityTier(editingProduct.qualityTier || "Company");
      setMMrp(String(editingProduct.mrp || ""));
      setMPurchase(String(editingProduct.purchasePrice || ""));
      setMSelling(String(editingProduct.sellingPrice || ""));
      setMNickname(editingProduct.nickname || "");
      setMBarcodes((editingProduct.barcodes || []).join(", "));
      setMStock(
        Object.fromEntries(
          ALL_SIZES.map((s) => [s, String(editingProduct.stock[s] || 0)])
        )
      );
      setMPhotoPreview(editingProduct.photoUrl || "");
      setMPhotoFile(null);
    }
  }

  function applyDetectedToDraft(label: ScannedLabel, photo?: File | Blob | null) {
    const matched = findMatchingProduct(products, {
      barcode: label.barcode,
      article: label.article,
      company: label.company,
      model: label.model,
    });

    setDetected({
      ...label,
      matchedProductId: matched?.id,
    });

    setDetCompany(label.company || matched?.company || "");
    setDetModel(label.model || matched?.model || "");
    setDetArticle(label.article || matched?.article || "");
    setDetSize(normalizeSize(label.size) || "7");
    setDetQty(1);
    setDetMrp(String(label.mrp || matched?.mrp || ""));
    setDetPurchasePrice(String(label.purchasePrice || matched?.purchasePrice || ""));
    setDetSellingPrice(
      String(matched?.sellingPrice || label.sellingPrice || label.mrp || label.purchasePrice || "")
    );
    setDetNickname(matched?.nickname || label.nickname || "");
    setDetColour(label.colour || matched?.colour || "");
    setDetCategory(label.category || matched?.category || "Slippers");

    if (photo) {
      setDetPhotoBlob(photo);
      const preview = URL.createObjectURL(photo);
      setDetPhotoPreview((old) => {
        if (old.startsWith("blob:")) URL.revokeObjectURL(old);
        return preview;
      });
    } else if (matched?.photoUrl) {
      setDetPhotoBlob(null);
      setDetPhotoPreview(matched.photoUrl);
    }

    const artBadge = label.article || matched?.article || "LABEL";
    setOverlayPrimary(`${artBadge} DETECTED`);
    setOverlaySecondary(label.size ? `SIZE ${normalizeSize(label.size)}` : "");
  }

  async function handleBarcodeDetected(rawCode: string) {
    const parsed = parseBarcodePayload(rawCode, { itemType, qualityTier });
    const matched = findMatchingProduct(products, {
      barcode: parsed.barcode,
      article: parsed.article,
      company: parsed.company,
      model: parsed.model,
    });

    // Fast-path for Continuous Scan: known barcode/article + known size -> auto-add +1 directly!
    if (continuous && matched && parsed.size) {
      playScanFeedback("in");
      setOverlayPrimary(`${matched.article} +1`);
      setOverlaySecondary(`SIZE ${parsed.size}`);
      const banner = await onQuickStockIn({
        matchedProduct: matched,
        barcode: parsed.barcode,
        company: matched.company,
        brand: matched.brand,
        model: matched.model,
        article: matched.article,
        category: matched.category,
        colour: matched.colour,
        itemType: matched.itemType,
        qualityTier: matched.qualityTier,
        mrp: parsed.mrp || matched.mrp,
        purchasePrice: matched.purchasePrice,
        sellingPrice: matched.sellingPrice,
        nickname: matched.nickname,
        size: parsed.size,
        quantity: 1,
        existingPhotoUrl: matched.photoUrl,
      });
      if (banner) {
        setGroupedBanner(banner);
        onToast(`Auto-added +1 ${matched.article} (Size ${parsed.size})`);
      }
      return;
    }

    playScanFeedback("in");
    applyDetectedToDraft(
      {
        ...parsed,
        source: matched ? "matched" : "barcode",
      },
      null
    );
    if (matched) {
      setScanStatus(`Matched ${matched.article}. Confirm size & add stock.`);
    } else {
      setScanStatus("Barcode read! Verify details or tap Scan Next for label OCR.");
    }
  }

  async function processImageFile(file: File | Blob) {
    setScanning(true);
    setScanStatus("Scanning label & barcode...");
    try {
      const parsed = await extractProductFromImage(
        file,
        { itemType, qualityTier },
        (status) => setScanStatus(status)
      );

      playScanFeedback("in");
      applyDetectedToDraft(parsed, file);

      if (parsed.article || parsed.mrp || parsed.size) {
        setScanStatus("Details extracted — check & tap Confirm Stock In.");
      } else {
        setScanStatus("Photo attached! Fill article/size once and save.");
      }
    } catch {
      playScanFeedback("error");
      setScanStatus("Could not read text clearly. Photo attached — fill details below.");
      applyDetectedToDraft({ source: "ocr", confidence: "low", itemType, qualityTier }, file);
    } finally {
      setScanning(false);
    }
  }

  async function handleConfirmStockIn() {
    const cleanArticle = detArticle.trim();
    const cleanSize = normalizeSize(detSize);

    if (!cleanArticle) {
      onToast("Please enter or scan an Article / Model Number.");
      return;
    }
    if (!cleanSize) {
      onToast("Please select a Size.");
      return;
    }

    setSubmitting(true);
    try {
      const matched = findMatchingProduct(products, {
        barcode: detected?.barcode,
        article: cleanArticle,
        company: detCompany,
        model: detModel,
      });

      const mrpNum = Number(detMrp || 0);
      const purchaseNum = Number(detPurchasePrice || 0);
      const sellingNum = Number(detSellingPrice || mrpNum || purchaseNum || 0);

      const banner = await onQuickStockIn({
        matchedProduct: matched,
        barcode: detected?.barcode,
        company: detCompany.trim() || (itemType === "Loose" ? "Loose" : "General"),
        brand: detCompany.trim(),
        model:
          detModel.trim() ||
          detNickname.trim() ||
          `${detCompany.trim() || ""} ${cleanArticle}`.trim(),
        article: cleanArticle,
        category: detCategory,
        colour: detColour.trim(),
        itemType,
        qualityTier,
        mrp: mrpNum > 0 ? mrpNum : sellingNum,
        purchasePrice: purchaseNum,
        sellingPrice: sellingNum,
        nickname: detNickname.trim(),
        size: cleanSize,
        quantity: Math.max(1, detQty),
        photoFile: detPhotoBlob,
        existingPhotoUrl: matched?.photoUrl || "",
      });

      if (banner) {
        setGroupedBanner(banner);
        playScanFeedback("in");
        if (continuous) {
          // Keep camera rolling, reset qty so next scan is instant
          setDetQty(1);
          setDetected(null);
          setDetPhotoBlob(null);
          setDetPhotoPreview("");
          setOverlayPrimary(`${banner.article} SAVED`);
          setOverlaySecondary(`SIZE ${banner.size}`);
          setScanStatus("Ready for next scan!");
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericStock = Object.fromEntries(
      ALL_SIZES.map((s) => [s, Math.max(0, Number(mStock[s] || 0))])
    );
    if (!mArticle.trim()) {
      onToast("Please enter an Article / Model Number.");
      return;
    }
    if (!ALL_SIZES.some((s) => numericStock[s] > 0) && !editingProduct) {
      onToast("Please enter quantity for at least one size.");
      return;
    }

    setMSaving(true);
    try {
      const ok = await onSaveFullProduct({
        editId: editingProduct?.id || null,
        company: mCompany.trim() || (mItemType === "Loose" ? "Loose" : "General"),
        brand: mBrand.trim(),
        model: mModel.trim() || mNickname.trim() || mArticle.trim(),
        article: mArticle.trim(),
        category: mCategory,
        colour: mColour.trim(),
        itemType: mItemType,
        qualityTier: mQualityTier,
        mrp: Number(mMrp || mSelling || 0),
        purchasePrice: Number(mPurchase || 0),
        sellingPrice: Number(mSelling || mMrp || 0),
        nickname: mNickname.trim(),
        barcodes: mBarcodes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        stock: numericStock,
        photoFile: mPhotoFile,
        existingPhotoUrl: editingProduct?.photoUrl || "",
      });

      if (ok) {
        setMCompany("");
        setMBrand("");
        setMModel("");
        setMArticle("");
        setMColour("");
        setMMrp("");
        setMPurchase("");
        setMSelling("");
        setMNickname("");
        setMBarcodes("");
        setMStock(Object.fromEntries(ALL_SIZES.map((s) => [s, "0"])));
        setMPhotoFile(null);
        setMPhotoPreview("");
        if (editingProduct) {
          onCancelEdit();
          setManualOpen(false);
        }
      }
    } finally {
      setMSaving(false);
    }
  }

  const sizesForMatrix =
    sizeTab === "CHILDRENS"
      ? SIZE_GROUPS.CHILDRENS
      : sizeTab === "KIDS"
      ? SIZE_GROUPS.KIDS
      : sizeTab === "ADULT"
      ? SIZE_GROUPS.ADULT
      : ALL_SIZES;

  const matchedForPreview = detArticle
    ? findMatchingProduct(products, {
        barcode: detected?.barcode,
        article: detArticle,
        company: detCompany,
        model: detModel,
      })
    : undefined;

  return (
    <section className="space-y-4">
      {/* Product Type Segmented Switch: Box vs Loose */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#E7E2D8] p-1">
        <button
          type="button"
          onClick={() => {
            setItemType("Box");
            setQualityTier("Company");
          }}
          className={`min-h-[42px] rounded-lg px-3 text-xs font-bold transition-all sm:text-sm ${
            itemType === "Box"
              ? "bg-white text-[#1C1B19] shadow-xs"
              : "text-[#49473F] hover:text-[#1C1B19]"
          }`}
        >
          Box / Company Item
        </button>
        <button
          type="button"
          onClick={() => {
            setItemType("Loose");
            setQualityTier("Normal");
          }}
          className={`min-h-[42px] rounded-lg px-3 text-xs font-bold transition-all sm:text-sm ${
            itemType === "Loose"
              ? "bg-white text-[#1C1B19] shadow-xs"
              : "text-[#49473F] hover:text-[#1C1B19]"
          }`}
        >
          Loose Item (Photo + Rate)
        </button>
      </div>

      {/* Scanner Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCameraActive((v) => !v)}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-3.5 text-xs font-bold transition-colors ${
              cameraActive
                ? "border-[#1B6B46] bg-[#1B6B46] text-white"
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
              if (file) processImageFile(file);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => setContinuous((v) => !v)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#E5E2DC] bg-white px-3 text-xs font-semibold text-[#1C1B19]"
          >
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                continuous
                  ? "border-[#1B6B46] bg-[#1B6B46] text-white"
                  : "border-[#CBC6BC] bg-white"
              }`}
            >
              {continuous && <Check className="h-2.5 w-2.5 stroke-[3]" />}
            </span>
            Continuous Scan
          </button>
        </div>

        {/* Tier toggle: Company vs Normal */}
        <div className="inline-flex rounded-lg border border-[#E5E2DC] bg-white p-0.5">
          {(["Company", "Normal"] as QualityTier[]).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setQualityTier(tier)}
              className={`min-h-[34px] rounded-md px-3 text-[11px] font-bold transition-colors ${
                qualityTier === tier
                  ? "bg-[#1C1B19] text-white"
                  : "text-[#6B6860] hover:text-[#1C1B19]"
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {/* Live Camera Viewfinder */}
      <CameraScanner
        mode="in"
        active={cameraActive}
        continuous={continuous}
        busy={scanning}
        statusText={scanStatus}
        overlayPrimary={overlayPrimary}
        overlaySecondary={overlaySecondary}
        actionLabel={detected ? "Scan Next" : "Read Label"}
        hintText="Point at box barcode or cover sticker"
        onBarcodeDetected={handleBarcodeDetected}
        onCaptureFrame={processImageFile}
        onError={(msg) => setScanStatus(msg)}
      />

      {/* LIVE DETECTED ITEM Review Card */}
      {detected && (
        <div className="ledger-card space-y-3.5 rounded-xl border-[#1B6B46]/35 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-wider text-[#6B6860] uppercase">
              Live Detected Item
            </span>
            <span className="rounded-md bg-[#E9F3E9] px-2 py-0.5 text-[11px] font-bold text-[#1B6B46]">
              {matchedForPreview
                ? `Groups into ${matchedForPreview.article}`
                : `+${detQty} Ready to Add`}
            </span>
          </div>

          {/* Product Summary Row */}
          <div className="flex items-start gap-3">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#F7F6F2]">
              {detPhotoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={detPhotoPreview} alt="Detected item" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#CBC6BC]">
                  <Package className="h-6 w-6" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={detArticle}
                  onChange={(e) => setDetArticle(e.target.value)}
                  placeholder="Article # (e.g. PAR-01)"
                  className="font-mono-code min-h-[38px] rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-xs font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
                <input
                  type="text"
                  value={detCompany}
                  onChange={(e) => setDetCompany(e.target.value)}
                  placeholder="Brand (e.g. Paragon)"
                  className="min-h-[38px] rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-xs font-semibold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={detModel}
                onChange={(e) => setDetModel(e.target.value)}
                placeholder="Official Product Name"
                className="min-h-[38px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-xs font-semibold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Size Quick Chips + Quantity Stepper */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#49473F]">Size</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#6B6860]">Qty</span>
                <button
                  type="button"
                  onClick={() => setDetQty((q) => Math.max(1, q - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E2DC] bg-white text-[#1C1B19]"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums w-7 text-center text-sm font-extrabold text-[#1C1B19]">
                  {detQty}
                </span>
                <button
                  type="button"
                  onClick={() => setDetQty((q) => q + 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E2DC] bg-white text-[#1C1B19]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              {[...SIZE_GROUPS.ADULT, ...SIZE_GROUPS.KIDS, ...SIZE_GROUPS.CHILDRENS].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setDetSize(s)}
                  className={`tabular-nums min-h-[36px] min-w-[40px] shrink-0 rounded-md border px-2 text-xs font-bold transition-colors ${
                    normalizeSize(detSize) === s
                      ? "border-[#1B6B46] bg-[#1B6B46] text-white"
                      : "border-[#E5E2DC] bg-[#F7F6F2] text-[#1C1B19] hover:border-[#CBC6BC]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Dual Pricing Row */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                {itemType === "Loose" ? "Purchase Rate (₹)" : "MRP (₹)"}
              </span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={itemType === "Loose" ? detPurchasePrice : detMrp}
                onChange={(e) =>
                  itemType === "Loose"
                    ? setDetPurchasePrice(e.target.value)
                    : setDetMrp(e.target.value)
                }
                placeholder="499"
                className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                Selling Price (₹)
              </span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={detSellingPrice}
                onChange={(e) => setDetSellingPrice(e.target.value)}
                placeholder="420"
                className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#1B6B46]/40 bg-white px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:outline-none"
              />
            </label>

            <label className="col-span-2 block sm:col-span-1">
              <span className="mb-1 block text-xs font-semibold text-[#49473F]">Colour</span>
              <input
                type="text"
                value={detColour}
                onChange={(e) => setDetColour(e.target.value)}
                placeholder="Black, Brown..."
                className="min-h-[44px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          {/* Nickname / Memory Label */}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-[#49473F]">
              Nickname / Memory Label
            </span>
            <input
              type="text"
              value={detNickname}
              onChange={(e) => setDetNickname(e.target.value)}
              placeholder="e.g. Black daily strap"
              className="min-h-[44px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirmStockIn}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1B6B46] px-4 text-sm font-bold text-white transition-colors hover:bg-[#145537] disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Confirm Stock In (+{detQty} Size {normalizeSize(detSize) || "?"})
          </button>
        </div>
      )}

      {/* Grouped Row Updated Banner */}
      {groupedBanner && (
        <div className="rounded-xl border border-[#B8D7C3] bg-[#E9F3E9] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#002111]">
              {groupedBanner.isNewProduct ? "New Article Created" : "Grouped Row Updated"}
            </p>
            <span className="font-mono-code text-xs font-bold text-[#1B6B46]">
              {groupedBanner.article}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#002111]/85">
            {groupedBanner.isNewProduct
              ? `Created row for ${groupedBanner.productName} with Size ${groupedBanner.size}.`
              : `Merged Size ${groupedBanner.size} into existing ${groupedBanner.productName} row. No duplicate created.`}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {groupedBanner.sizeSnapshot.map((s) => (
              <span
                key={s.size}
                className={`tabular-nums rounded-md border px-2 py-1 text-[11.5px] font-bold ${
                  s.isChanged
                    ? "border-[#1B6B46] bg-white text-[#1B6B46]"
                    : "border-[#C5DEC9] bg-white/80 text-[#1C1B19]"
                }`}
              >
                {s.size}: {s.available}
                {s.isChanged ? ` (+${groupedBanner.addedQty})` : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Expandable Manual Entry / Bulk Size Matrix / Edit Product */}
      <div className="ledger-card overflow-hidden rounded-xl">
        <button
          type="button"
          onClick={() => {
            if (editingProduct) return;
            setManualOpen((v) => !v);
          }}
          className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-[#F7F6F2]"
        >
          <div>
            <p className="text-sm font-bold text-[#1C1B19]">
              {editingProduct
                ? `Editing ${editingProduct.article} — ${getProductDisplayName(editingProduct)}`
                : "Manual Entry & Bulk Size Matrix"}
            </p>
            <p className="text-[11px] text-[#6B6860]">
              {editingProduct
                ? "Update official name, nickname, dual prices, or size counts."
                : "Add multiple sizes at once or register items without a sticker."}
            </p>
          </div>
          {manualOpen ? (
            <ChevronUp className="h-4 w-4 text-[#6B6860]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#6B6860]" />
          )}
        </button>

        {manualOpen && (
          <form onSubmit={handleManualSubmit} className="space-y-4 border-t border-[#E5E2DC] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Article / Model Number *
                </span>
                <input
                  required
                  value={mArticle}
                  onChange={(e) => setMArticle(e.target.value)}
                  placeholder="e.g. PAR-01 or 003"
                  className="font-mono-code min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Company / Brand
                </span>
                <input
                  value={mCompany}
                  onChange={(e) => setMCompany(e.target.value)}
                  placeholder="e.g. Paragon, Walkaroo, Bata"
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Official Product Name
                </span>
                <input
                  value={mModel}
                  onChange={(e) => setMModel(e.target.value)}
                  placeholder="e.g. Max Daily Strap Sandal"
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Custom Nickname / Memory Label
                </span>
                <input
                  value={mNickname}
                  onChange={(e) => setMNickname(e.target.value)}
                  placeholder="e.g. Black daily strap"
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  MRP (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  value={mMrp}
                  onChange={(e) => setMMrp(e.target.value)}
                  placeholder="499"
                  className="tabular-nums min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Custom Selling Price (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  value={mSelling}
                  onChange={(e) => setMSelling(e.target.value)}
                  placeholder="420"
                  className="tabular-nums min-h-[42px] w-full rounded-lg border border-[#1B6B46]/40 bg-white px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Purchase Rate (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  value={mPurchase}
                  onChange={(e) => setMPurchase(e.target.value)}
                  placeholder="Optional"
                  className="tabular-nums min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Colour
                </span>
                <input
                  value={mColour}
                  onChange={(e) => setMColour(e.target.value)}
                  placeholder="Black, Navy, Olive..."
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-[#49473F]">Type</span>
                  <select
                    value={mItemType}
                    onChange={(e) => setMItemType(e.target.value as ItemType)}
                    className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-sm font-medium text-[#1C1B19]"
                  >
                    <option value="Box">Box Item</option>
                    <option value="Loose">Loose Item</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-[#49473F]">Tier</span>
                  <select
                    value={mQualityTier}
                    onChange={(e) => setMQualityTier(e.target.value as QualityTier)}
                    className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-2.5 text-sm font-medium text-[#1C1B19]"
                  >
                    <option value="Company">Company</option>
                    <option value="Normal">Normal</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">Category</span>
                <select
                  value={mCategory}
                  onChange={(e) => setMCategory(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19]"
                >
                  {FOOTWEAR_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Saved Barcodes (comma separated)
                </span>
                <input
                  value={mBarcodes}
                  onChange={(e) => setMBarcodes(e.target.value)}
                  placeholder="e.g. 8901234567890"
                  className="font-mono-code min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-xs font-medium text-[#1C1B19]"
                />
              </label>

              <div>
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Product Photo
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => manualPhotoRef.current?.click()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-xs font-semibold text-[#1C1B19]"
                  >
                    <ImagePlus className="h-4 w-4 text-[#1B6B46]" />
                    Choose Photo
                  </button>
                  <input
                    ref={manualPhotoRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setMPhotoFile(f);
                      setMPhotoPreview(URL.createObjectURL(f));
                    }}
                  />
                  {mPhotoPreview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mPhotoPreview}
                      alt="Preview"
                      className="h-10 w-10 rounded-md border border-[#E5E2DC] object-cover"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Size Matrix */}
            <div className="rounded-xl border border-[#E5E2DC] bg-[#F7F6F2] p-3">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1C1B19]">
                  Size Quantities {editingProduct ? "(Total Stock)" : "(Add to Row)"}
                </span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["ADULT", "5–14"],
                      ["KIDS", "K5–K13"],
                      ["CHILDRENS", "M1–M5"],
                      ["ALL", "All"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSizeTab(id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                        sizeTab === id
                          ? "bg-[#1C1B19] text-white"
                          : "border border-[#E5E2DC] bg-white text-[#49473F]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                {sizesForMatrix.map((s) => (
                  <div key={s} className="rounded-lg border border-[#E5E2DC] bg-white p-1.5 text-center">
                    <span className="mb-0.5 block text-[10px] font-bold text-[#6B6860]">{s}</span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={mStock[s] ?? "0"}
                      onChange={(e) =>
                        setMStock((prev) => ({ ...prev, [s]: e.target.value }))
                      }
                      className="tabular-nums w-full rounded bg-[#F7F6F2] py-1 text-center text-xs font-bold text-[#1C1B19] focus:outline-none focus:ring-1 focus:ring-[#1B6B46]"
                    />
                  </div>
                ))}
              </div>
            </div>

            {mSelling && mMrp && Number(mSelling) !== Number(mMrp) && (
              <p className="text-xs text-[#6B6860] tabular-nums">
                Customer sees{" "}
                <span className="line-through">MRP {formatINR(Number(mMrp))}</span>{" "}
                <span className="font-bold text-[#1B6B46]">
                  {formatINR(Number(mSelling))}
                </span>
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={mSaving}
                className="min-h-[46px] rounded-lg bg-[#1B6B46] px-5 text-xs font-bold text-white hover:bg-[#145537] disabled:opacity-50"
              >
                {mSaving
                  ? "Saving..."
                  : editingProduct
                  ? "Save Product Updates"
                  : "Save Grouped Article"}
              </button>
              {editingProduct && (
                <button
                  type="button"
                  onClick={() => {
                    onCancelEdit();
                    setManualOpen(false);
                    setMStock(
                      Object.fromEntries(
                        Object.entries(createEmptySizeMap()).map(([k, v]) => [k, String(v)])
                      )
                    );
                  }}
                  className="min-h-[46px] rounded-lg border border-[#E5E2DC] bg-white px-4 text-xs font-bold text-[#49473F]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
