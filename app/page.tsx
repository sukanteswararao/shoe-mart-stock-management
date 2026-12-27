"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  MessageSquare,
  PlusSquare,
  Receipt,
  RefreshCw,
  Search,
  Store,
  Tag,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  buildSizesStockPayload,
  createEmptySizeMap,
  createSizeSnapshot,
  findMatchingProduct,
  getAvailableForSize,
  getProductDisplayName,
  isSameLocalDay,
  mapDbProduct,
  mapDbSale,
  normalizeBarcode,
} from "@/lib/inventory";
import {
  AppTab,
  GroupedUpdateBanner,
  ItemType,
  LedgerFilter,
  Product,
  QualityTier,
  RecentDeduction,
  Sale,
} from "@/lib/types";
import { LedgerView } from "@/components/LedgerView";
import { StockInView } from "@/components/StockInView";
import { StockOutView } from "@/components/StockOutView";
import { SalesHistoryView } from "@/components/SalesHistoryView";
import { WhatsAppReportSheet } from "@/components/WhatsAppReportSheet";

export default function Home() {
  const [activeTab, setActiveTab] = useState<AppTab>("Ledger");
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState("");
  const [search, setSearch] = useState("");
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>("All");
  const [reportOpen, setReportOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [recentDeductions, setRecentDeductions] = useState<RecentDeduction[]>([]);
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 3200);
  }, []);

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setSyncError("");

      const [prodRes, salesRes] = await Promise.all([
        supabase.from("products").select("*").order("created_at", { ascending: false }),
        supabase.from("sales").select("*").order("created_at", { ascending: false }),
      ]);

      if (prodRes.error || salesRes.error) {
        setSyncError("Could not reach cloud database. Check your internet connection.");
        return;
      }

      const mappedProducts = (prodRes.data || []).map(mapDbProduct);
      const byId = new Map(mappedProducts.map((p) => [p.id, p]));
      const mappedSales = (salesRes.data || []).map((s) => mapDbSale(s, byId));

      setProducts(mappedProducts);
      setSales(mappedSales);
    } catch {
      setSyncError("Network offline — changes will sync once reconnected.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const [prodRes, salesRes] = await Promise.all([
          supabase.from("products").select("*").order("created_at", { ascending: false }),
          supabase.from("sales").select("*").order("created_at", { ascending: false }),
        ]);

        if (!active) return;

        if (prodRes.error || salesRes.error) {
          setSyncError("Could not reach cloud database. Check your internet connection.");
          return;
        }

        const mappedProducts = (prodRes.data || []).map(mapDbProduct);
        const byId = new Map(mappedProducts.map((p) => [p.id, p]));
        const mappedSales = (salesRes.data || []).map((s) => mapDbSale(s, byId));

        setProducts(mappedProducts);
        setSales(mappedSales);
      } catch {
        if (active) setSyncError("Network offline — changes will sync once reconnected.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();

    const channel = supabase
      .channel("shoe-mart-ledger-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "products" }, () => {
        void loadData(true);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, () => {
        void loadData(true);
      })
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadData]);

  async function uploadPhotoIfNeeded(
    photoFile?: File | Blob | null,
    existingUrl?: string
  ): Promise<string> {
    if (!photoFile) return existingUrl || "";
    try {
      const mime = photoFile.type || "image/jpeg";
      const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const filePath = `products/${fileName}`;

      const { error } = await supabase.storage
        .from("slippers-photos")
        .upload(filePath, photoFile, { contentType: mime });

      if (error) {
        showToast(`Photo upload skipped: ${error.message}`);
        return existingUrl || "";
      }

      const { data } = supabase.storage.from("slippers-photos").getPublicUrl(filePath);
      return data.publicUrl || existingUrl || "";
    } catch {
      return existingUrl || "";
    }
  }

  // Inline update nickname or selling price directly from Ledger cards
  async function handleInlineUpdate(
    product: Product,
    patch: { nickname?: string; sellingPrice?: number }
  ) {
    const nextNickname = patch.nickname !== undefined ? patch.nickname : product.nickname;
    const nextSelling =
      patch.sellingPrice !== undefined ? patch.sellingPrice : product.sellingPrice;

    // Optimistic update for snappy counter UX
    setProducts((prev) =>
      prev.map((p) =>
        p.id === product.id
          ? { ...p, nickname: nextNickname, sellingPrice: nextSelling }
          : p
      )
    );

    const payload = buildSizesStockPayload({
      stock: product.stock,
      sold: product.sold,
      nickname: nextNickname,
      mrp: product.mrp,
      itemType: product.itemType,
      qualityTier: product.qualityTier,
      barcodes: product.barcodes,
      lastScannedAt: product.lastScannedAt,
    });

    const { error } = await supabase
      .from("products")
      .update({
        selling_price: nextSelling,
        sizes_stock: payload,
      })
      .eq("id", product.id);

    if (error) {
      showToast(`Save failed: ${error.message}`);
      loadData(true);
      return;
    }

    if (patch.nickname !== undefined) showToast(`Nickname saved for ${product.article}`);
    if (patch.sellingPrice !== undefined)
      showToast(`Selling price updated for ${product.article}`);
  }

  // Single-row grouped Stock In (Box & Loose items merge onto the same article row!)
  async function handleQuickStockIn(payload: {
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
  }): Promise<GroupedUpdateBanner | null> {
    const existing =
      payload.matchedProduct ||
      findMatchingProduct(products, {
        barcode: payload.barcode,
        article: payload.article,
        company: payload.company,
        model: payload.model,
      });

    const photoUrl = await uploadPhotoIfNeeded(
      payload.photoFile,
      existing?.photoUrl || payload.existingPhotoUrl
    );

    const normBarcode = normalizeBarcode(payload.barcode || "");

    if (existing) {
      const nextStock = {
        ...existing.stock,
        [payload.size]: (existing.stock[payload.size] || 0) + payload.quantity,
      };
      const nextBarcodes = Array.from(
        new Set([...(existing.barcodes || []), ...(normBarcode ? [normBarcode] : [])])
      );
      const nextMrp = payload.mrp > 0 ? payload.mrp : existing.mrp;
      const nextSelling =
        payload.sellingPrice > 0 ? payload.sellingPrice : existing.sellingPrice;
      const nextPurchase =
        payload.purchasePrice > 0 ? payload.purchasePrice : existing.purchasePrice;
      const nextNickname = payload.nickname || existing.nickname;

      const sizesStockPayload = buildSizesStockPayload({
        stock: nextStock,
        sold: existing.sold,
        nickname: nextNickname,
        mrp: nextMrp,
        itemType: existing.itemType || payload.itemType,
        qualityTier: existing.qualityTier || payload.qualityTier,
        barcodes: nextBarcodes,
        lastScannedAt: new Date().toISOString(),
      });

      const { error } = await supabase
        .from("products")
        .update({
          company_name: existing.company || payload.company,
          brand_name: existing.brand || payload.brand,
          model_number: existing.model || payload.model,
          category: existing.category || payload.category,
          colour: existing.colour || payload.colour,
          purchase_price: nextPurchase,
          selling_price: nextSelling,
          photo_url: photoUrl || existing.photoUrl || "",
          sizes_stock: sizesStockPayload,
        })
        .eq("id", existing.id);

      if (error) {
        showToast(`Stock update failed: ${error.message}`);
        return null;
      }

      const updated: Product = {
        ...existing,
        mrp: nextMrp,
        purchasePrice: nextPurchase,
        sellingPrice: nextSelling,
        nickname: nextNickname,
        barcodes: nextBarcodes,
        stock: nextStock,
        photoUrl: photoUrl || existing.photoUrl || "",
      };

      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(`Merged +${payload.quantity} (Size ${payload.size}) into ${updated.article}`);

      return {
        productId: updated.id,
        article: updated.article,
        productName: getProductDisplayName(updated),
        size: payload.size,
        addedQty: payload.quantity,
        isNewProduct: false,
        sizeSnapshot: createSizeSnapshot(updated, payload.size),
        timestamp: new Date().toISOString(),
      };
    }

    // Create brand-new grouped row
    const initialStock = createEmptySizeMap();
    initialStock[payload.size] = payload.quantity;
    const emptySold = createEmptySizeMap();
    const barcodes = normBarcode ? [normBarcode] : [];

    const sizesStockPayload = buildSizesStockPayload({
      stock: initialStock,
      sold: emptySold,
      nickname: payload.nickname,
      mrp: payload.mrp || payload.sellingPrice,
      itemType: payload.itemType,
      qualityTier: payload.qualityTier,
      barcodes,
      lastScannedAt: new Date().toISOString(),
    });

    const { data, error } = await supabase
      .from("products")
      .insert({
        company_name: payload.company,
        brand_name: payload.brand,
        model_number: payload.model,
        article_number: payload.article,
        category: payload.category,
        colour: payload.colour,
        purchase_price: payload.purchasePrice,
        selling_price: payload.sellingPrice,
        photo_url: photoUrl,
        sizes_stock: sizesStockPayload,
      })
      .select("*")
      .single();

    if (error || !data) {
      showToast(`Could not save item: ${error?.message || "Unknown error"}`);
      return null;
    }

    const created = mapDbProduct(data);
    setProducts((prev) => [created, ...prev]);
    showToast(`Added ${created.article} (Size ${payload.size}) to ledger`);

    return {
      productId: created.id,
      article: created.article,
      productName: getProductDisplayName(created),
      size: payload.size,
      addedQty: payload.quantity,
      isNewProduct: true,
      sizeSnapshot: createSizeSnapshot(created, payload.size),
      timestamp: new Date().toISOString(),
    };
  }

  // Manual full form create/edit (always groups by article on new adds!)
  async function handleSaveFullProduct(params: {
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
  }): Promise<boolean> {
    const photoUrl = await uploadPhotoIfNeeded(params.photoFile, params.existingPhotoUrl);

    if (params.editId) {
      const existing = products.find((p) => p.id === params.editId);
      if (!existing) return false;

      const sizesStock = buildSizesStockPayload({
        stock: params.stock,
        sold: existing.sold,
        nickname: params.nickname,
        mrp: params.mrp,
        itemType: params.itemType,
        qualityTier: params.qualityTier,
        barcodes: params.barcodes,
        lastScannedAt: existing.lastScannedAt,
      });

      const { error } = await supabase
        .from("products")
        .update({
          company_name: params.company,
          brand_name: params.brand,
          model_number: params.model,
          article_number: params.article,
          category: params.category,
          colour: params.colour,
          purchase_price: params.purchasePrice,
          selling_price: params.sellingPrice,
          photo_url: photoUrl,
          sizes_stock: sizesStock,
        })
        .eq("id", params.editId);

      if (error) {
        showToast(`Update error: ${error.message}`);
        return false;
      }

      showToast(`Updated ${params.article}`);
      await loadData(true);
      return true;
    }

    // Check if article already exists -> merge sizes instead of duplicating!
    const existing = findMatchingProduct(products, {
      article: params.article,
      company: params.company,
      model: params.model,
    });

    if (existing) {
      const mergedStock = { ...existing.stock };
      Object.entries(params.stock).forEach(([size, qty]) => {
        if (qty > 0) mergedStock[size] = (mergedStock[size] || 0) + qty;
      });
      const mergedBarcodes = Array.from(
        new Set([...(existing.barcodes || []), ...params.barcodes.map(normalizeBarcode)])
      ).filter(Boolean);

      const sizesStock = buildSizesStockPayload({
        stock: mergedStock,
        sold: existing.sold,
        nickname: params.nickname || existing.nickname,
        mrp: params.mrp || existing.mrp,
        itemType: params.itemType,
        qualityTier: params.qualityTier,
        barcodes: mergedBarcodes,
      });

      const { error } = await supabase
        .from("products")
        .update({
          company_name: params.company || existing.company,
          brand_name: params.brand || existing.brand,
          model_number: params.model || existing.model,
          category: params.category || existing.category,
          colour: params.colour || existing.colour,
          purchase_price: params.purchasePrice || existing.purchasePrice,
          selling_price: params.sellingPrice || existing.sellingPrice,
          photo_url: photoUrl || existing.photoUrl || "",
          sizes_stock: sizesStock,
        })
        .eq("id", existing.id);

      if (error) {
        showToast(`Merge error: ${error.message}`);
        return false;
      }

      showToast(`Merged sizes into existing row ${existing.article}`);
      await loadData(true);
      return true;
    }

    const sizesStock = buildSizesStockPayload({
      stock: params.stock,
      sold: createEmptySizeMap(),
      nickname: params.nickname,
      mrp: params.mrp,
      itemType: params.itemType,
      qualityTier: params.qualityTier,
      barcodes: params.barcodes,
    });

    const { error } = await supabase.from("products").insert({
      company_name: params.company,
      brand_name: params.brand,
      model_number: params.model,
      article_number: params.article,
      category: params.category,
      colour: params.colour,
      purchase_price: params.purchasePrice,
      selling_price: params.sellingPrice,
      photo_url: photoUrl,
      sizes_stock: sizesStock,
    });

    if (error) {
      showToast(`Save error: ${error.message}`);
      return false;
    }

    showToast(`Created article ${params.article}`);
    await loadData(true);
    return true;
  }

  async function handleDeleteProduct(product: Product) {
    if (!window.confirm(`Delete ${product.article} (${getProductDisplayName(product)})?`)) {
      return;
    }
    const { error } = await supabase.from("products").delete().eq("id", product.id);
    if (error) {
      showToast(`Delete failed: ${error.message}`);
      return;
    }
    setProducts((prev) => prev.filter((p) => p.id !== product.id));
    showToast(`Deleted ${product.article}`);
  }

  // Stock Out: Deduct sale & log transaction
  async function handleDeductSale(
    product: Product,
    size: string,
    qty = 1
  ): Promise<RecentDeduction | null> {
    const prevAvail = getAvailableForSize(product, size);
    if (prevAvail < qty) {
      showToast(`Only ${prevAvail} pairs left for ${product.article} Size ${size}.`);
      return null;
    }

    const nextSold = {
      ...product.sold,
      [size]: (product.sold[size] || 0) + qty,
    };

    const { data: saleRow, error: saleErr } = await supabase
      .from("sales")
      .insert({
        product_id: product.id,
        product_name: getProductDisplayName(product),
        article_number: product.article,
        size,
        quantity: qty,
        selling_price: product.sellingPrice,
        total_amount: qty * product.sellingPrice,
      })
      .select("*")
      .single();

    if (saleErr) {
      showToast(`Sale error: ${saleErr.message}`);
      return null;
    }

    const payload = buildSizesStockPayload({
      stock: product.stock,
      sold: nextSold,
      nickname: product.nickname,
      mrp: product.mrp,
      itemType: product.itemType,
      qualityTier: product.qualityTier,
      barcodes: product.barcodes,
      lastScannedAt: product.lastScannedAt,
    });

    const { error: prodErr } = await supabase
      .from("products")
      .update({ sizes_stock: payload })
      .eq("id", product.id);

    if (prodErr) {
      showToast(`Stock sync error: ${prodErr.message}`);
      return null;
    }

    const newAvail = Math.max(0, prevAvail - qty);
    const updatedProduct: Product = { ...product, sold: nextSold };
    setProducts((prev) => prev.map((p) => (p.id === product.id ? updatedProduct : p)));
    if (saleRow) {
      const mapped = mapDbSale(saleRow, new Map([[product.id, updatedProduct]]));
      setSales((prev) => [mapped, ...prev]);
    }

    const deduction: RecentDeduction = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      saleId: saleRow?.id ? String(saleRow.id) : undefined,
      productId: product.id,
      productName: getProductDisplayName(product),
      article: product.article,
      nickname: product.nickname,
      size,
      quantity: qty,
      price: product.sellingPrice,
      prevAvailable: prevAvail,
      newAvailable: newAvail,
      photoUrl: product.photoUrl,
      timestamp: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setRecentDeductions((prev) => [deduction, ...prev].slice(0, 20));
    showToast(`Deducted -${qty} ${product.article} (Size ${size})`);
    return deduction;
  }

  async function handleUndoDeduction(deduction: RecentDeduction) {
    if (deduction.saleId) {
      await supabase.from("sales").delete().eq("id", deduction.saleId);
    }
    const product = products.find((p) => p.id === deduction.productId);
    if (product) {
      const nextSold = {
        ...product.sold,
        [deduction.size]: Math.max(0, (product.sold[deduction.size] || 0) - deduction.quantity),
      };
      const payload = buildSizesStockPayload({
        stock: product.stock,
        sold: nextSold,
        nickname: product.nickname,
        mrp: product.mrp,
        itemType: product.itemType,
        qualityTier: product.qualityTier,
        barcodes: product.barcodes,
        lastScannedAt: product.lastScannedAt,
      });
      await supabase.from("products").update({ sizes_stock: payload }).eq("id", product.id);
    }

    setRecentDeductions((prev) => prev.filter((d) => d.id !== deduction.id));
    showToast(`Undid sale — restored +${deduction.quantity} ${deduction.article} (Size ${deduction.size})`);
    loadData(true);
  }

  async function handleUpdateSale(sale: Sale, newQty: number, newPrice: number) {
    if (newQty < 1 || newPrice < 0) return;

    const product = products.find(
      (p) => p.id === sale.productId || p.article === sale.article
    );
    const diff = newQty - sale.quantity;

    if (product && diff > 0) {
      const avail = getAvailableForSize(product, sale.size);
      if (diff > avail) {
        showToast(`Only ${avail} more pairs available in Size ${sale.size}.`);
        return;
      }
    }

    const { error } = await supabase
      .from("sales")
      .update({
        quantity: newQty,
        selling_price: newPrice,
        total_amount: newQty * newPrice,
      })
      .eq("id", sale.id);

    if (error) {
      showToast(`Sale update failed: ${error.message}`);
      return;
    }

    if (product && diff !== 0) {
      const nextSold = {
        ...product.sold,
        [sale.size]: Math.max(0, (product.sold[sale.size] || 0) + diff),
      };
      const payload = buildSizesStockPayload({
        stock: product.stock,
        sold: nextSold,
        nickname: product.nickname,
        mrp: product.mrp,
        itemType: product.itemType,
        qualityTier: product.qualityTier,
        barcodes: product.barcodes,
        lastScannedAt: product.lastScannedAt,
      });
      await supabase.from("products").update({ sizes_stock: payload }).eq("id", product.id);
    }

    showToast("Sale updated & stock synced");
    loadData(true);
  }

  async function handleDeleteSale(sale: Sale) {
    if (
      !window.confirm(
        `Delete sale of ${sale.article} (Size ${sale.size}, ${sale.quantity} pairs)? Stock will be restored.`
      )
    ) {
      return;
    }

    const { error } = await supabase.from("sales").delete().eq("id", sale.id);
    if (error) {
      showToast(`Delete failed: ${error.message}`);
      return;
    }

    const product = products.find(
      (p) => p.id === sale.productId || p.article === sale.article
    );
    if (product) {
      const nextSold = {
        ...product.sold,
        [sale.size]: Math.max(0, (product.sold[sale.size] || 0) - sale.quantity),
      };
      const payload = buildSizesStockPayload({
        stock: product.stock,
        sold: nextSold,
        nickname: product.nickname,
        mrp: product.mrp,
        itemType: product.itemType,
        qualityTier: product.qualityTier,
        barcodes: product.barcodes,
        lastScannedAt: product.lastScannedAt,
      });
      await supabase.from("products").update({ sizes_stock: payload }).eq("id", product.id);
    }

    showToast(`Sale deleted — restored +${sale.quantity} (Size ${sale.size})`);
    loadData(true);
  }

  const soldTodayCount = useMemo(
    () =>
      sales
        .filter((s) => isSameLocalDay(s.createdAt))
        .reduce((sum, s) => sum + s.quantity, 0),
    [sales]
  );

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#1C1B19]">
      {/* Sticky Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5E2DC] bg-[#F7F6F2]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E9F3E9] text-[#1B6B46]">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg leading-tight font-extrabold tracking-tight text-[#1C1B19]">
                Shoe Mart
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => loadData(false)}
              aria-label="Refresh inventory"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#49473F] hover:bg-[#F6F0E6]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#C5FFC9] px-3 text-xs font-bold text-[#002109] transition-colors hover:bg-[#AEF5B3] sm:px-3.5"
            >
              <MessageSquare className="h-4 w-4" />
              <span>WhatsApp Report</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto max-w-5xl space-y-3.5 px-4 pt-3 pb-24 sm:px-6">
        {/* Unified Search Bar */}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6B6860]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search article #, brand, or nickname..."
            className="min-h-[44px] w-full rounded-xl border border-[#E5E2DC] bg-white pr-9 pl-10 text-sm font-medium text-[#1C1B19] placeholder:text-[#6B6860] focus:border-[#1B6B46] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#6B6860] hover:bg-[#F7F6F2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Segmented Navigation Bar */}
        <nav
          aria-label="Inventory sections"
          className="grid grid-cols-4 gap-1 rounded-xl bg-[#E7E2D8] p-1"
        >
          {(
            [
              { id: "Ledger", icon: Archive, activeClass: "bg-white text-[#1C1B19] shadow-xs" },
              {
                id: "Stock In",
                icon: PlusSquare,
                activeClass: "bg-[#1B6B46] text-white shadow-xs",
              },
              {
                id: "Stock Out",
                icon: Tag,
                activeClass: "bg-[#B83B2A] text-white shadow-xs",
              },
              { id: "Sales", icon: Receipt, activeClass: "bg-white text-[#1C1B19] shadow-xs" },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition-all sm:text-[13px] ${
                  active ? tab.activeClass : "text-[#49473F] hover:text-[#1C1B19]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.id}</span>
              </button>
            );
          })}
        </nav>

        {/* Sync Warning */}
        {syncError && (
          <div className="rounded-xl border border-[#F2D1B8] bg-[#FFEDE3] px-3.5 py-2.5 text-xs font-semibold text-[#4D2600]">
            {syncError}
          </div>
        )}

        {/* Active View */}
        {activeTab === "Ledger" && (
          <LedgerView
            products={products}
            search={search}
            filter={ledgerFilter}
            onFilterChange={setLedgerFilter}
            onInlineUpdate={handleInlineUpdate}
            onEdit={(p) => {
              setEditingProduct(p);
              setActiveTab("Stock In");
            }}
            onDelete={handleDeleteProduct}
            onQuickAddStock={() => setActiveTab("Stock In")}
          />
        )}

        {activeTab === "Stock In" && (
          <StockInView
            products={products}
            editingProduct={editingProduct}
            onCancelEdit={() => setEditingProduct(null)}
            onQuickStockIn={handleQuickStockIn}
            onSaveFullProduct={handleSaveFullProduct}
            onToast={showToast}
          />
        )}

        {activeTab === "Stock Out" && (
          <StockOutView
            products={products}
            recentDeductions={recentDeductions}
            soldTodayCount={soldTodayCount}
            search={search}
            onDeductSale={handleDeductSale}
            onUndoDeduction={handleUndoDeduction}
            onToast={showToast}
          />
        )}

        {activeTab === "Sales" && (
          <SalesHistoryView
            sales={sales}
            search={search}
            onUpdateSale={handleUpdateSale}
            onDeleteSale={handleDeleteSale}
          />
        )}
      </main>

      {/* WhatsApp Report Sheet / Modal */}
      <WhatsAppReportSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        products={products}
        sales={sales}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed right-4 bottom-5 left-4 z-50 mx-auto max-w-md rounded-xl bg-[#1C1B19] px-4 py-3 text-center text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
