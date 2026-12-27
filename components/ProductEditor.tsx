"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Trash2, X } from "lucide-react";
import { ALL_SIZES, FOOTWEAR_CATEGORIES, Product, SIZE_GROUPS } from "@/lib/types";
import { formatINR, getAvailableForSize, getProductDisplayName, normalizeBarcode } from "@/lib/inventory";
import { Mode, validateProduct } from "@/lib/stock";

export function ProductEditor({ initial, busy, close, onSave, onDelete, scan }: {
  initial: Product;
  busy: boolean;
  close: () => void;
  onSave: (product: Product, photo?: Blob, sizes?: Record<string, number>, code?: string) => Promise<void>;
  onDelete?: () => void;
  scan?: { mode: Mode; code: string; size: string; photo?: Blob; known: boolean };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [product, setProduct] = useState(initial);
  const [photo, setPhoto] = useState(scan?.photo);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState(scan?.code || "");
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string,number>>(() =>
    Object.fromEntries(ALL_SIZES.map(s => [s, scan ? Number(s === scan.size) : getAvailableForSize(initial,s)])));
  const sale = scan?.mode === "out";

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (!photo) return;
    const preview = URL.createObjectURL(photo);
    const id = window.setTimeout(() => setUrl(preview), 0);
    return () => { window.clearTimeout(id); URL.revokeObjectURL(preview); };
  }, [photo]);

  function field(key: "article" | "brand" | "company" | "nickname" | "colour" | "model" |
    "sellingPrice" | "mrp" | "purchasePrice", title: string) {
    const price = typeof product[key] === "number";
    return <label>{title}<input className="field" type={price ? "number" : "text"}
      min={key === "sellingPrice" ? 0.01 : price ? 0 : undefined} step={price ? "0.01" : undefined}
      inputMode={price ? "decimal" : undefined} required={key === "article" || key === "sellingPrice"}
      value={price && !product[key] ? "" : product[key]} placeholder={price ? "0" : ""}
      onChange={e => setProduct({ ...product, [key]: price ? Number(e.target.value) : e.target.value })}/>
    </label>;
  }

  function select(key: "category" | "itemType" | "qualityTier", title: string, values: readonly string[]) {
    return <label>{title}<select value={product[key]} className="field"
      onChange={e => setProduct({ ...product, [key]: e.target.value })}>
      {values.map(s => <option key={s}>{s}</option>)}
    </select></label>;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const p = { ...product };
      if (!p.company.trim()) p.company = p.brand.trim() || (p.itemType === "Loose" ? "Loose" : "General");
      if (!scan) {
        p.stock = { ...product.stock };
        for (const s of ALL_SIZES) p.stock[s] = counts[s] + (p.sold[s] || 0);
      } else if (!Object.values(counts).some(n => n > 0)) {
        throw Error("Enter the number of pairs for at least one size.");
      }
      validateProduct(p);
      await onSave(p, photo, counts, normalizeBarcode(code));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the article details.");
    }
  }

  return <dialog className="editor" ref={dialog} aria-label="Article details" onCancel={e => {
    e.preventDefault(); if (!busy) close();
  }}>
    <form onSubmit={submit}>
      <div className="editor-head">
        <h2>{!scan ? "Edit article" : sale ? "Choose pairs to sell" : scan.known ? "Add pairs" : "New article"}</h2>
        <button type="button" aria-label="Close" className="icon" onClick={close} disabled={busy}><X size={20}/></button>
      </div>
      <div className="editor-body">
        {scan && <div className="scan-details">
          <strong>{scan.known ? getProductDisplayName(product) : "Check the box details"}</strong>
          <div>Article <b>{product.article || "—"}</b> · Colour <b>{product.colour || "—"}</b></div>
          <div>Size <b>{Object.keys(counts).filter(s => counts[s] > 0).join(", ") || "Choose below"}</b> · MRP <b>{product.mrp ? formatINR(product.mrp) : "—"}</b></div>
          {scan.known && <div>Selling price <b>{formatINR(product.sellingPrice)}</b></div>}
        </div>}
        {!sale && <div className="photo">
          {(photo ? url : product.photoUrl) &&
            /* eslint-disable-next-line @next/next/no-img-element */
            <img alt="Article preview" src={photo ? url : product.photoUrl}/>}
          <label className="btn"><Camera size={17}/>{photo || product.photoUrl ? "Replace photo" : "Take photo"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => setPhoto(e.target.files?.[0])}/>
          </label>
          <label className="link">Gallery<input className="sr-only" type="file" accept="image/*"
            onChange={e => setPhoto(e.target.files?.[0])}/></label>
          {photo && <button type="button" aria-label="Discard photo" className="icon" onClick={() => setPhoto(undefined)}><X size={15}/></button>}
        </div>}
        {!scan?.known && <>
          <div className="form-grid">
            {field("brand","Brand")}{field("article","Article number *")}
            {field("model","Product name")}{field("colour","Colour")}
            {select("category","Category", FOOTWEAR_CATEGORIES)}{field("mrp","MRP ₹")}
            {field("purchasePrice","Purchase price ₹")}{field("sellingPrice","Selling price ₹ *")}
          </div>
          <details open={!scan}><summary>More details</summary>
            <div className="form-grid">
              {field("nickname","Nickname")}{field("company","Company")}
              {select("itemType","Packing",["Box","Loose"])}{select("qualityTier","Quality",["Company","Normal"])}
            </div>
          </details>
        </>}
        {scan?.known && !sale && <div className="form-grid">{field("colour","Box colour")}{field("mrp","Box MRP ₹")}</div>}
        {scan && !sale && <label>Barcode <input className="field" value={code} onChange={e => setCode(e.target.value)}/></label>}
        {!scan && product.barcodes.map(b => <div className="code-row" key={b}>
          <span>{b}</span>
          <select className="field" aria-label={"Size for " + b} value={product.barcodeSizes?.[b] || ""}
            onChange={e => setProduct({ ...product, barcodeSizes: { ...product.barcodeSizes, [b]: e.target.value } })}>
            <option value="">Ask size</option>{ALL_SIZES.map(s => <option key={s} value={s}>Size {s}</option>)}
          </select>
          <button type="button" className="icon" aria-label="Unlink barcode" onClick={() => {
            const links = { ...product.barcodeSizes };
            delete links[b];
            const boxes = { ...product.boxDetails };
            delete boxes[b];
            setProduct({ ...product, barcodeSizes: links, boxDetails: boxes, barcodes: product.barcodes.filter(x => x !== b) });
          }}><X size={16}/></button>
        </div>)}
        <h3>{!scan ? "Available pairs by size" : sale ? "Pairs to sell" : "Pairs to add"}</h3>
        {([["Adult", SIZE_GROUPS.ADULT], ["Kids", SIZE_GROUPS.KIDS], ["Children", SIZE_GROUPS.CHILDRENS]] as const)
          .map(([title, sizes]) => {
            const visible = sizes.filter(s => !sale || getAvailableForSize(product,s) > 0);
            if (!visible.length) return null;
            return <details key={title} open={sale || title === "Adult" || visible.some(s => counts[s] > 0)}>
              <summary>{title}</summary>
              <div className="size-grid">{visible.map(s => <label key={s}>
                {s}{sale && <small>{getAvailableForSize(product,s)} left</small>}
                <input className="field" aria-label={"Size " + s} type="number" inputMode="numeric"
                  min="0" max={sale ? getAvailableForSize(product,s) : undefined}
                  value={counts[s] || ""} placeholder="0" onChange={e => setCounts({ ...counts, [s]: Number(e.target.value) })}/>
              </label>)}</div>
            </details>;
          })}
      </div>
      <div className="editor-foot">
        {error && <p role="alert" className="problem">{error}</p>}
        {onDelete && <button disabled={busy} type="button" onClick={onDelete} className="icon danger" aria-label="Delete article"><Trash2 size={19}/></button>}
        <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
        <button className="btn primary" disabled={busy}><Check size={18}/>{busy ? "Saving…" : scan ? "Add to list" : "Save changes"}</button>
      </div>
    </form>
  </dialog>;
}
