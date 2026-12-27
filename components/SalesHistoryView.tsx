"use client";

import { useState } from "react";
import { Pencil, Receipt, Trash2, X } from "lucide-react";
import { formatINR } from "@/lib/inventory";
import { Thumbnail } from "./Sneaker";
import { filterSalesForReport, totals } from "@/lib/whatsapp";
import { Sale } from "@/lib/types";

type SalesHistoryViewProps = {
  onReport: () => void;
  sales: Sale[];
  search: string;
  onUpdateSale: (sale: Sale, newQty: number, newPrice: number) => Promise<void>;
  onDeleteSale: (sale: Sale) => Promise<void>;
};

export function SalesHistoryView({
  sales, onReport,
  search,
  onUpdateSale,
  onDeleteSale,
}: SalesHistoryViewProps) {
  const [editing, setEditing] = useState<Sale | null>(null);
  const [qtyDraft, setQtyDraft] = useState("1");
  const [priceDraft, setPriceDraft] = useState("0");
  const [saving, setSaving] = useState(false);

  const q = search.trim().toLowerCase();
  const filtered = sales.filter((s) => {
    if (!q) return true;
    return [s.productName, s.article, s.nickname || "", s.size, s.paymentMode, s.colour]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  const totalUnits = filtered.reduce((sum, s) => sum + s.quantity, 0);
  const totalRevenue = filtered.reduce((sum, s) => sum + s.quantity * s.price, 0);

  function openEdit(s: Sale) {
    setEditing(s);
    setQtyDraft(String(s.quantity));
    setPriceDraft(String(s.price));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await onUpdateSale(editing, Number(qtyDraft), Number(priceDraft));
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3.5">
      <div className="revenue-cards">
        {(["Today","Weekly","Monthly"] as const).map(timeframe=>{
          const summary = totals(filterSalesForReport(sales,{timeframe,includeSold:true,includePhotos:false,includeStock:false}),[]);
          return <div className="panel" key={timeframe}>
            <span>{timeframe}</span><strong>{formatINR(summary.revenue)}</strong>
            <small>{summary.pairs} pairs · {timeframe === "Today" ? "Today" : timeframe === "Weekly" ? "7 days" : "30 days"}</small>
          </div>;
        })}
      </div>
      <button className="btn primary" onClick={onReport}>WhatsApp report</button>
      <div className="ledger-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
        <div>
          <p className="text-xs font-semibold text-[#60708A]">Sales Ledger</p>
          <p className="tabular-nums text-base font-extrabold text-[#141E36]">
            {totalUnits} {totalUnits === 1 ? "pair" : "pairs"} sold · {formatINR(totalRevenue)}
          </p>
        </div>
        <span className="rounded-md bg-[#EDF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#3F506E] tabular-nums">
          {filtered.length} {filtered.length === 1 ? "transaction" : "transactions"}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="ledger-card flex flex-col items-center justify-center rounded-xl px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#60708A]">
            <Receipt className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-[#141E36]">No sales logged yet</p>
          <p className="mt-1 text-xs text-[#60708A]">
            Sales deducted via Stock Out will automatically appear here.
          </p>
        </div>
      ) : (
        <div className="ledger-card divide-y divide-[#DFE5EE] overflow-hidden rounded-xl">
          {filtered.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#F5F7FB]/60"
            >
              <Thumbnail url={s.photoUrl} category="Slippers"/>
              <div className="min-w-0 flex-1">
                <strong className="pay-tag">{s.paymentMode || "Unrecorded"}</strong>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono-code text-xs font-bold text-[#141E36]">
                    {s.article || "—"}
                  </span>
                  <span className="rounded-md border border-[#DFE5EE] bg-[#F5F7FB] px-1.5 py-0.5 text-[10px] font-bold text-[#141E36] tabular-nums">
                    Size {s.size}
                  </span>
                  <span className="text-[11px] text-[#60708A]">{s.date}</span>
                </div>
                <p className="truncate text-sm font-bold text-[#141E36]">{s.productName} {s.colour}</p>
                {s.nickname && (
                  <p className="truncate text-[11px] text-[#60708A]">{s.nickname}</p>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right tabular-nums">
                  <p className="text-sm font-extrabold text-[#141E36]">
                    {formatINR(s.quantity * s.price)}
                  </p>
                  <p className="text-[11px] font-medium text-[#60708A]">
                    {s.quantity} × {formatINR(s.price)}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    aria-label="Edit sale"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE5EE] bg-white text-[#3F506E] hover:bg-[#F5F7FB]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSale(s)}
                    aria-label="Delete sale"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#F1C7C1] bg-[#FFEDEA] text-[#B83B2A] hover:bg-[#FFDCD6]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Sale Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141E36]/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#DFE5EE] bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#141E36]">Edit Sale</h3>
                <p className="text-xs text-[#60708A]">
                  <span className="font-mono-code font-semibold">{editing.article}</span> ·{" "}
                  Size {editing.size} · {editing.productName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFE5EE] text-[#3F506E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#3F506E]">
                  Quantity Sold
                </span>
                <input
                  type="number"
                  min="1"
                  required
                  value={qtyDraft}
                  onChange={(e) => setQtyDraft(e.target.value)}
                  className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#DFE5EE] bg-[#F5F7FB] px-3 text-sm font-bold text-[#141E36] focus:border-[#2855DF] focus:bg-white focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-[#60708A]">
                  Inventory count will automatically adjust.
                </span>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#3F506E]">
                  Selling Price per Pair (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={priceDraft}
                  onChange={(e) => setPriceDraft(e.target.value)}
                  className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#DFE5EE] bg-[#F5F7FB] px-3 text-sm font-bold text-[#141E36] focus:border-[#2855DF] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[42px] rounded-lg border border-[#DFE5EE] bg-white px-4 text-xs font-bold text-[#3F506E] hover:bg-[#F5F7FB]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] rounded-lg bg-[#2855DF] px-4 text-xs font-bold text-white hover:bg-[#173BB3] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
