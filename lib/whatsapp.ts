import {
  formatINR,
  getActiveSizes,
  getAvailableForSize,
  getProductAvailable,
  getProductDisplayName,
  getProductStatus,
} from "./inventory";
import { ALL_SIZES, Product, Sale } from "./types";

export type ReportTimeframe = "Weekly" | "Monthly" | "On-Demand";

export type ReportOptions = {
  timeframe: ReportTimeframe;
  customStartDate?: string;
  customEndDate?: string;
  includeStock: boolean;
  includeSold: boolean;
  includePhotos: boolean;
};

export function filterSalesForReport(sales: Sale[], options: ReportOptions): Sale[] {
  const now = new Date();
  if (options.timeframe === "Weekly") {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 7);
    return sales.filter((s) => new Date(s.createdAt) >= cutoff);
  }
  if (options.timeframe === "Monthly") {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 30);
    return sales.filter((s) => new Date(s.createdAt) >= cutoff);
  }

  // On-Demand: optional custom range, else all sales
  return sales.filter((s) => {
    const t = new Date(s.createdAt).getTime();
    if (options.customStartDate) {
      const start = new Date(options.customStartDate).setHours(0, 0, 0, 0);
      if (t < start) return false;
    }
    if (options.customEndDate) {
      const end = new Date(options.customEndDate).setHours(23, 59, 59, 999);
      if (t > end) return false;
    }
    return true;
  });
}

function getDateRangeLabel(options: ReportOptions): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const now = new Date();

  if (options.timeframe === "Weekly") {
    const start = new Date(now);
    start.setDate(start.getDate() - 7);
    return `${fmt(start)} – ${fmt(now)}`;
  }
  if (options.timeframe === "Monthly") {
    const start = new Date(now);
    start.setDate(start.getDate() - 30);
    return `${fmt(start)} – ${fmt(now)}`;
  }
  if (options.customStartDate || options.customEndDate) {
    const s = options.customStartDate ? fmt(new Date(options.customStartDate)) : "Start";
    const e = options.customEndDate ? fmt(new Date(options.customEndDate)) : fmt(now);
    return `${s} – ${e}`;
  }
  return `As of ${fmt(now)}`;
}

export function buildWhatsAppReportText(
  products: Product[],
  sales: Sale[],
  options: ReportOptions
): string {
  const title =
    options.timeframe === "Weekly"
      ? "WEEKLY REPORT"
      : options.timeframe === "Monthly"
      ? "MONTHLY REPORT"
      : "ON-DEMAND REPORT";

  const lines: string[] = [];
  lines.push(`*SHOE MART — ${title}*`);
  lines.push(getDateRangeLabel(options));
  lines.push("");

  if (options.includeStock) {
    const totalAvail = products.reduce((sum, p) => sum + getProductAvailable(p), 0);
    lines.push(`*AVAILABLE STOCK (${totalAvail} pairs)*`);
    if (products.length === 0) {
      lines.push("• No products in ledger yet.");
    } else {
      products.forEach((p) => {
        const avail = getProductAvailable(p);
        const status = getProductStatus(p);
        const active = getActiveSizes(p)
          .map((s) => `${s}:${getAvailableForSize(p, s)}`)
          .filter((entry) => !entry.endsWith(":0"));
        const label = p.nickname
          ? `${p.article} (${p.nickname})`
          : `${p.article} (${getProductDisplayName(p)})`;
        const flag = status === "Out of Stock" ? " [OUT]" : status === "Low Stock" ? " [LOW]" : "";
        const pricePart = p.itemType === "Loose" ? ` · ${formatINR(p.sellingPrice)}` : ` · ${formatINR(p.sellingPrice)}`;
        const sizesPart = active.length > 0 ? ` [${active.join(", ")}]` : "";
        lines.push(`• ${label}: ${avail} pcs${pricePart}${sizesPart}${flag}`);
      });
    }
    lines.push("");
  }

  if (options.includeSold) {
    const filtered = filterSalesForReport(sales, options);
    const totalSoldPairs = filtered.reduce((sum, s) => sum + s.quantity, 0);
    const totalRevenue = filtered.reduce((sum, s) => sum + s.quantity * s.price, 0);

    lines.push(`*SOLD SUMMARY (${totalSoldPairs} pairs · ${formatINR(totalRevenue)})*`);
    if (filtered.length === 0) {
      lines.push("• No sales recorded in this period.");
    } else {
      const grouped = new Map<
        string,
        { label: string; size: string; qty: number; total: number }
      >();
      filtered.forEach((s) => {
        const key = `${s.article}|${s.size}`;
        const existing = grouped.get(key);
        const label = s.article || s.productName;
        if (existing) {
          existing.qty += s.quantity;
          existing.total += s.quantity * s.price;
        } else {
          grouped.set(key, {
            label,
            size: s.size,
            qty: s.quantity,
            total: s.quantity * s.price,
          });
        }
      });

      Array.from(grouped.values())
        .sort((a, b) => b.qty - a.qty)
        .forEach((row) => {
          lines.push(
            `• ${row.label} (Size ${row.size}): ${row.qty} pcs — ${formatINR(row.total)}`
          );
        });
    }
    lines.push("");
  }

  lines.push("_Sent from Shoe Mart Ledger_");
  return lines.join("\n").trim();
}

export function cleanWhatsAppPhone(input: string): string {
  const digits = (input || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function openWhatsAppChat(text: string, phoneNumber?: string) {
  const phone = cleanWhatsAppPhone(phoneNumber || "");
  const encoded = encodeURIComponent(text);
  const url = phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Attempt native Web Share with photo files + text (supported on iOS Safari & Android Chrome -> share directly to WhatsApp).
 * Falls back cleanly to wa.me text link if file sharing isn't available or CORS blocks a photo.
 */
export async function shareReportToWhatsApp(params: {
  text: string;
  phoneNumber?: string;
  photoItems: Array<{ url: string; filename: string }>;
  includePhotos: boolean;
}): Promise<"shared" | "whatsapp-link"> {
  if (
    params.includePhotos &&
    params.photoItems.length > 0 &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function"
  ) {
    try {
      const files: File[] = [];
      for (const item of params.photoItems.slice(0, 6)) {
        const res = await fetch(item.url);
        if (!res.ok) continue;
        const blob = await res.blob();
        const ext = blob.type.includes("png") ? "png" : "jpg";
        files.push(
          new File([blob], `${item.filename}.${ext}`, {
            type: blob.type || "image/jpeg",
          })
        );
      }

      if (files.length > 0 && navigator.canShare({ files })) {
        await navigator.share({
          title: "Shoe Mart Inventory Report",
          text: params.text,
          files,
        });
        return "shared";
      }
    } catch (err) {
      // User cancelled share sheet or browser rejected cross-origin fetch -> fall back below
      if (err instanceof Error && err.name === "AbortError") {
        return "shared";
      }
    }
  }

  openWhatsAppChat(params.text, params.phoneNumber);
  return "whatsapp-link";
}

export function exportInventoryCSV(products: Product[]) {
  const rows: string[][] = [
    [
      "Article",
      "Company",
      "Model / Product Name",
      "Nickname",
      "Type",
      "Tier",
      "Category",
      "Colour",
      "Size",
      "Stock",
      "Sold",
      "Available",
      "MRP",
      "Purchase Rate",
      "Selling Price",
      "Barcodes",
    ],
  ];

  products.forEach((p) => {
    const active = ALL_SIZES.filter((s) => (p.stock[s] || 0) > 0 || (p.sold[s] || 0) > 0);
    const list = active.length > 0 ? active : ["—"];
    list.forEach((size) => {
      const stock = size === "—" ? 0 : p.stock[size] || 0;
      const sold = size === "—" ? 0 : p.sold[size] || 0;
      rows.push([
        p.article,
        p.company,
        p.model,
        p.nickname || "",
        p.itemType,
        p.qualityTier,
        p.category,
        p.colour,
        size,
        String(stock),
        String(sold),
        String(Math.max(0, stock - sold)),
        String(p.mrp || 0),
        String(p.purchasePrice || 0),
        String(p.sellingPrice || 0),
        (p.barcodes || []).join(" | "),
      ]);
    });
  });

  const csv = rows
    .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `shoe-mart-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
