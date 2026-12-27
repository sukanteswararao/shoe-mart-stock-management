"use client";

import { useState } from "react";
import { Pencil, Receipt, Trash2, X } from "lucide-react";
import { formatINR } from "@/lib/inventory";
import { Sale } from "@/lib/types";

type SalesHistoryViewProps = {
  sales: Sale[];
  search: string;
  onUpdateSale: (sale: Sale, newQty: number, newPrice: number) => Promise<void>;
  onDeleteSale: (sale: Sale) => Promise<void>;
};

export function SalesHistoryView({
  sales,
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
    return [s.productName, s.article, s.nickname || "", s.size]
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
      {/* Summary Header */}
      <div className="ledger-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
        <div>
          <p className="text-xs font-semibold text-[#6B6860]">Sales Ledger</p>
          <p className="tabular-nums text-base font-extrabold text-[#1C1B19]">
            {totalUnits} pairs sold · {formatINR(totalRevenue)}
          </p>
        </div>
        <span className="rounded-md bg-[#F6F0E6] px-2.5 py-1 text-[11px] font-semibold text-[#49473F] tabular-nums">
          {filtered.length} transactions
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="ledger-card flex flex-col items-center justify-center rounded-xl px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F6F0E6] text-[#6B6860]">
            <Receipt className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-[#1C1B19]">No sales logged yet</p>
          <p className="mt-1 text-xs text-[#6B6860]">
            Sales deducted via Stock Out will automatically appear here.
          </p>
        </div>
      ) : (
        <div className="ledger-card divide-y divide-[#E5E2DC] overflow-hidden rounded-xl">
          {filtered.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#F7F6F2]/60"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono-code text-xs font-bold text-[#1C1B19]">
                    {s.article || "—"}
                  </span>
                  <span className="rounded-md border border-[#E5E2DC] bg-[#F7F6F2] px-1.5 py-0.5 text-[10px] font-bold text-[#1C1B19] tabular-nums">
                    Size {s.size}
                  </span>
                  <span className="text-[11px] text-[#6B6860]">{s.date}</span>
                </div>
                <p className="truncate text-sm font-bold text-[#1C1B19]">{s.productName}</p>
                {s.nickname && (
                  <p className="truncate text-[11px] text-[#6B6860]">{s.nickname}</p>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right tabular-nums">
                  <p className="text-sm font-extrabold text-[#1C1B19]">
                    {formatINR(s.quantity * s.price)}
                  </p>
                  <p className="text-[11px] font-medium text-[#6B6860]">
                    {s.quantity} × {formatINR(s.price)}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    aria-label="Edit sale"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#49473F] hover:bg-[#F7F6F2]"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1B19]/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E2DC] bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#1C1B19]">Edit Sale</h3>
                <p className="text-xs text-[#6B6860]">
                  <span className="font-mono-code font-semibold">{editing.article}</span> ·{" "}
                  Size {editing.size} · {editing.productName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E2DC] text-[#49473F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Quantity Sold
                </span>
                <input
                  type="number"
                  min="1"
                  required
                  value={qtyDraft}
                  onChange={(e) => setQtyDraft(e.target.value)}
                  className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-[#6B6860]">
                  Inventory count will automatically adjust.
                </span>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#49473F]">
                  Selling Price per Pair (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={priceDraft}
                  onChange={(e) => setPriceDraft(e.target.value)}
                  className="tabular-nums min-h-[44px] w-full rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 text-sm font-bold text-[#1C1B19] focus:border-[#1B6B46] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[42px] rounded-lg border border-[#E5E2DC] bg-white px-4 text-xs font-bold text-[#49473F] hover:bg-[#F7F6F2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] rounded-lg bg-[#1B6B46] px-4 text-xs font-bold text-white hover:bg-[#145537] disabled:opacity-50"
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
