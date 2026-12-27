import {
  formatINR, inventoryItem,
  getActiveSizes,
  getProductAvailable,
  getProductDisplayName,
  getProductStatus,
} from "./inventory";
import { Product, Sale } from "./types";

export type Expense = { id: string; date: string; name: string; amount: number };
export type ReportTimeframe = "Today" | "Weekly" | "Monthly" | "On-Demand";

export type ReportOptions = {
  timeframe: ReportTimeframe;
  customStartDate?: string;
  customEndDate?: string;
  includeStock: boolean;
  includeSold: boolean;
  includePhotos: boolean;
  expenses?: Expense[];
};

export function dayKey(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}

function reportRange(options: ReportOptions) {
  if (options.timeframe === "On-Demand")
    return [options.customStartDate || "", options.customEndDate || ""];
  const start = new Date();
  start.setDate(start.getDate() - (options.timeframe === "Weekly" ? 6 : options.timeframe === "Monthly" ? 29 : 0));
  return [dayKey(start), dayKey()];
}

function inRange(day: string, [start, end]: string[]) {
  return (!start || day >= start) && (!end || day <= end);
}

export function filterSalesForReport(sales: Sale[], options: ReportOptions): Sale[] {
  const range = reportRange(options);
  return sales.filter(s => inRange(dayKey(new Date(s.createdAt)), range));
}

export function expensesForReport(options: ReportOptions) {
  const range = reportRange(options);
  return (options.expenses || []).filter(e => inRange(e.date, range));
}

export function totals(sales: Sale[], expenses: Expense[]) {
  let revenue = 0, cost = 0, missing = 0, pairs = 0, estimated = false;
  let min = Infinity, max = 0;
  for (const sale of sales) {
    revenue += Math.round(sale.price * 100) * sale.quantity;
    pairs += sale.quantity;
    min = Math.min(min, sale.price);
    max = Math.max(max, sale.price);
    if (!sale.unitCost || sale.unitCost < 0) missing += sale.quantity;
    else {
      cost += Math.round(sale.unitCost * 100) * sale.quantity;
      estimated ||= !!sale.estimatedCost;
    }
  }
  const overhead = expenses.reduce((n,e) => n + Math.round(e.amount * 100), 0);
  return {
    pairs, min: pairs ? min : 0, max, missing, estimated,
    revenue: revenue / 100, cost: cost / 100, overhead: overhead / 100,
    gross: missing ? null : (revenue - cost) / 100,
    net: missing ? null : (revenue - cost - overhead) / 100,
  };
}

export function buildWhatsAppReportText(products: Product[], sales: Sale[], options: ReportOptions) {
  const [start, end] = reportRange(options);
  const date = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("en-IN",
    { day:"numeric",month:"short",year:"numeric" });
  const period = !start && !end ? "All dates" : start === end ? date(start) :
    (start ? date(start) : "Start") + " – " + (end ? date(end) : "Now");
  const lines = ["*SHOE MART*", period, ""];
  if (options.includeSold) {
    const filtered = filterSalesForReport(sales, options);
    const expenses = expensesForReport(options);
    const f = totals(filtered, expenses);
    lines.push("*SALES & COSTS*", "Pairs sold  " + f.pairs, "Sales revenue  " + formatINR(f.revenue));
    if (f.pairs) lines.push("Min / max per pair  " + formatINR(f.min) + " / " + formatINR(f.max));
    lines.push((f.missing ? "Known cost of sold pairs  " : "Cost of sold pairs  ") + formatINR(f.cost));
    if (f.gross !== null) lines.push((f.gross >= 0 ? "Gross profit  " : "Gross loss  ") + formatINR(Math.abs(f.gross)));
    lines.push("Shop expenses  " + formatINR(f.overhead));
    if (f.net === null) {
      lines.push("*Profit pending* · Missing purchase cost for " + f.missing + " pair(s).");
    } else {
      lines.push("Total cost  " + formatINR(f.cost + f.overhead),
        "*" + (f.estimated ? "Estimated " : "") + (f.net >= 0 ? "Net profit  " : "Net loss  ") + formatINR(Math.abs(f.net)) + "*");
    }
    if (f.estimated) lines.push("Earlier sales use the article’s current purchase price.");
    lines.push("Includes expenses recorded on this device.");
    if (expenses.length) {
      lines.push("", "*SHOP EXPENSES*");
      expenses.forEach(e => lines.push("• " + date(e.date) + " · " + e.name + " · " + formatINR(e.amount)));
    }
    if (filtered.length) {
      const ranked = new Map<string,{label:string; qty:number}>();
      for (const sale of filtered) {
        const key = sale.productId || sale.productName + "#" + sale.article;
        const entry = ranked.get(key) || {label:[sale.productName,sale.article !== sale.productName && sale.article,sale.colour].filter(Boolean).join(" · "),qty:0};
        entry.qty += sale.quantity;
        ranked.set(key,entry);
      }
      const modes = ["Cash","UPI"] as const;
      for (const mode of modes) {
        const amount = totals(filtered.filter(s => s.paymentMode === mode),[]).revenue;
        if (amount) lines.push(mode + "  " + formatINR(amount));
      }
      lines.push("", "*TOP SELLERS*");
      [...ranked.values()].sort((a,b) => b.qty-a.qty).slice(0,10).forEach((r,i) =>
        lines.push((i+1) + ". " + r.label + " · " + r.qty + " pairs"));
    }
    if (filtered.length) lines.push("", "*SOLD BY SIZE*");
    const groups = new Map<string, { label: string; qty: number; amount: number }>();
    for (const sale of filtered) {
      const key = JSON.stringify([sale.productId || sale.productName, sale.article, sale.size]);
      const group = groups.get(key) || {
        label: sale.productName + " #" + sale.article + " · Size " + sale.size, qty: 0, amount: 0,
      };
      group.qty += sale.quantity;
      group.amount += sale.price * sale.quantity;
      groups.set(key, group);
    }
    for (const g of groups.values()) lines.push("• " + g.label + " × " + g.qty + " · " + formatINR(g.amount));
  }
  if (options.includeStock) {
    const count = products.reduce((n,p) => n + getProductAvailable(p), 0);
    const low = products.filter(p => getProductStatus(p) !== "In Stock").length;
    lines.push("", "*CURRENT STOCK* · " + count + " pairs", products.length + " articles · " + low + " low or empty");
    for (const p of products) {
      const sizes = Object.entries(inventoryItem(p).sizes).map(([s,n]) => s + "×" + n).join("  ");
      lines.push("• " + (p.itemType === "Loose" ? getProductDisplayName(p) : p.company + " #" + p.article) + " " + p.colour +
        " · " + formatINR(p.sellingPrice) + " · " + getProductAvailable(p) + " pairs", sizes);
    }
  }
  return lines.join("\n").trim();
}

export function cleanWhatsAppPhone(input: string): string {
  const digits = (input || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function reportLink(text: string, phoneNumber = process.env.NEXT_PUBLIC_REPORT_PHONE || "") {
  return "https://wa.me/" + cleanWhatsAppPhone(phoneNumber) + "?text=" + encodeURIComponent(text);
}

export function openWhatsAppChat(text: string, phoneNumber?: string) {
  const url = reportLink(text, phoneNumber);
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
    const active = getActiveSizes(p);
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
