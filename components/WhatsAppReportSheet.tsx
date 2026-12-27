"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Send,
  X,
} from "lucide-react";
import {
  buildWhatsAppReportText,
  exportInventoryCSV,
  ReportTimeframe,
  shareReportToWhatsApp,
} from "@/lib/whatsapp";
import { formatINR, getProductAvailable } from "@/lib/inventory";
import { Product, Sale } from "@/lib/types";

type WhatsAppReportSheetProps = {
  open: boolean;
  onClose: () => void;
  products: Product[];
  sales: Sale[];
};

const STORAGE_PHONE_KEY = "shoe_mart_whatsapp_number";

export function WhatsAppReportSheet({
  open,
  onClose,
  products,
  sales,
}: WhatsAppReportSheetProps) {
  const [timeframe, setTimeframe] = useState<ReportTimeframe>("Weekly");
  const [includeStock, setIncludeStock] = useState(true);
  const [includeSold, setIncludeSold] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneLoaded, setPhoneLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState("");

  if (open && !phoneLoaded && typeof window !== "undefined") {
    setPhoneLoaded(true);
    try {
      const saved = localStorage.getItem(STORAGE_PHONE_KEY);
      if (saved) setPhone(saved);
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  const reportText = useMemo(() => {
    if (!open) return "";
    return buildWhatsAppReportText(products, sales, {
      timeframe,
      customStartDate,
      customEndDate,
      includeStock,
      includeSold,
      includePhotos,
    });
  }, [open, products, sales, timeframe, customStartDate, customEndDate, includeStock, includeSold, includePhotos]);

  const photoProducts = useMemo(
    () => products.filter((p) => Boolean(p.photoUrl)).slice(0, 6),
    [products]
  );

  if (!open) return null;

  function updatePhone(val: string) {
    setPhone(val);
    try {
      localStorage.setItem(STORAGE_PHONE_KEY, val);
    } catch {
      // ignore
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setFeedback("Could not copy automatically. Select preview text manually.");
    }
  }

  function handleDownloadTxt() {
    const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shoe-mart-${timeframe.toLowerCase()}-report-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSend() {
    setSending(true);
    setFeedback("");
    try {
      const result = await shareReportToWhatsApp({
        text: reportText,
        phoneNumber: phone,
        includePhotos,
        photoItems: photoProducts.map((p) => ({
          url: p.photoUrl!,
          filename: `${p.article || "item"}-${p.sellingPrice}`,
        })),
      });
      if (result === "whatsapp-link") {
        setFeedback("Opened WhatsApp with your formatted report.");
      } else {
        setFeedback("Share sheet opened — choose WhatsApp to send text & photos.");
      }
    } finally {
      setSending(false);
    }
  }

  const totalPairs = products.reduce((sum, p) => sum + getProductAvailable(p), 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1C1B19]/45 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#E5E2DC] bg-[#FFFFFF] shadow-xl sm:rounded-2xl">
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#CBC6BC]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E2DC] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E9F3E9] text-[#1B6B46]">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1C1B19]">WhatsApp Report</h2>
              <p className="text-[11px] font-medium text-[#6B6860] tabular-nums">
                {products.length} articles · {totalPairs} pairs in stock
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report sheet"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#49473F] hover:bg-[#F7F6F2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Timeframe segmented control */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-[#49473F]">Report Timeframe</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#E7E2D8] p-1">
              {(["Weekly", "Monthly", "On-Demand"] as ReportTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`min-h-[38px] rounded-md text-xs font-bold transition-all ${
                    timeframe === tf
                      ? "bg-white text-[#1C1B19] shadow-xs"
                      : "text-[#49473F] hover:text-[#1C1B19]"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          {/* Optional date range for On-Demand */}
          {timeframe === "On-Demand" && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-[#6B6860]">From Date</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-xs font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-[#6B6860]">To Date</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-xs font-medium text-[#1C1B19] focus:border-[#1B6B46] focus:outline-none"
                />
              </label>
            </div>
          )}

          {/* Recipient Number */}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-[#49473F]">
              WhatsApp Number (Optional — leave blank to pick contact)
            </span>
            <input
              type="tel"
              inputMode="tel"
              placeholder="e.g. 9876543210 or 919876543210"
              value={phone}
              onChange={(e) => updatePhone(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-medium text-[#1C1B19] placeholder:text-[#6B6860]/70 focus:border-[#1B6B46] focus:outline-none"
            />
          </label>

          {/* Checkboxes */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#49473F]">Include in Message</p>
            {[
              {
                label: "Available Stock List",
                checked: includeStock,
                onChange: () => setIncludeStock((v) => !v),
              },
              {
                label: "Sold Items Summary",
                checked: includeSold,
                onChange: () => setIncludeSold((v) => !v),
              },
              {
                label: `Item Photos (${photoProducts.length} available)`,
                checked: includePhotos,
                onChange: () => setIncludePhotos((v) => !v),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onChange}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-[#E5E2DC] bg-[#F7F6F2]/60 px-3.5 text-left transition-colors hover:bg-[#F6F0E6]"
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                    item.checked
                      ? "border-[#1B6B46] bg-[#1B6B46] text-white"
                      : "border-[#CBC6BC] bg-white"
                  }`}
                >
                  {item.checked && <Check className="h-3.5 w-3.5 stroke-[2.75]" />}
                </span>
                <span className="text-sm font-medium text-[#1C1B19]">{item.label}</span>
              </button>
            ))}
          </div>

          {/* Preview Box */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#49473F]">Message & Photo Preview</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#49473F] hover:bg-[#F7F6F2]"
                >
                  {copied ? <Check className="h-3 w-3 text-[#1B6B46]" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#49473F] hover:bg-[#F7F6F2]"
                >
                  <Download className="h-3 w-3" />
                  .txt
                </button>
                <button
                  type="button"
                  onClick={() => exportInventoryCSV(products)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#49473F] hover:bg-[#F7F6F2]"
                >
                  <FileSpreadsheet className="h-3 w-3" />
                  CSV
                </button>
              </div>
            </div>
            <pre className="font-mono-code max-h-52 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#E5E2DC] bg-[#F7F6F2] p-3.5 text-[11.5px] leading-relaxed text-[#1C1B19]">
              {reportText || "Select at least one section to include in the report."}
            </pre>
          </div>

          {/* Photo preview strip */}
          {includePhotos && photoProducts.length > 0 && (
            <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
              {photoProducts.map((p) => (
                <div
                  key={p.id}
                  className="w-32 shrink-0 overflow-hidden rounded-lg border border-[#E5E2DC] bg-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.photoUrl}
                    alt={p.article || p.model}
                    className="h-20 w-full object-cover"
                  />
                  <div className="px-2 py-1.5">
                    <p className="font-mono-code truncate text-[11px] font-bold text-[#1C1B19]">
                      {p.article} · {formatINR(p.sellingPrice)}
                    </p>
                    <p className="truncate text-[10px] text-[#6B6860] tabular-nums">
                      {getProductAvailable(p)} pcs
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {feedback && (
            <p className="rounded-lg border border-[#E5E2DC] bg-[#E9F3E9] px-3 py-2 text-xs font-semibold text-[#002111]">
              {feedback}
            </p>
          )}
        </div>

        {/* Sticky Bottom CTA */}
        <div className="border-t border-[#E5E2DC] bg-white px-4 py-3 sm:px-5">
          <button
            type="button"
            disabled={sending || (!includeStock && !includeSold)}
            onClick={handleSend}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-bold text-[#002109] transition-colors hover:bg-[#1FB958] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sending
              ? "Preparing WhatsApp Share..."
              : includePhotos && photoProducts.length > 0
              ? "Send Text + Photos to WhatsApp"
              : "Send Report to WhatsApp"}
          </button>
        </div>
      </div>
    </div>
  );
}
