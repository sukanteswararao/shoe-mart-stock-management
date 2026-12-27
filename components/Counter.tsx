"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Minus, Plus, ScanBarcode, Search, Trash2, X } from "lucide-react";
import { formatINR, getProductAvailable, getProductDisplayName, normalizeBarcode } from "@/lib/inventory";
import { parseBarcodePayload, playScanFeedback } from "@/lib/labelParser";
import { extractProductFromImage } from "@/lib/scanner";
import { identity, Line, matchScan, Mode, newProduct, preview, searchProduct } from "@/lib/stock";
import { Product, ScannedLabel } from "@/lib/types";
import { CameraScanner } from "./CameraScanner";
import { ProductEditor } from "./ProductEditor";
import { Thumbnail } from "./Sneaker";

type Draft = { product: Product; code: string; size: string; known: boolean; photo?: Blob };

function snapshot(video: HTMLVideoElement) {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  return new Promise<Blob | undefined>(resolve =>
    canvas.toBlob(blob => resolve(blob || undefined), "image/jpeg", 0.88));
}

export function Counter({ mode, products, lines, setLines, blocked, saving, confirm, onSales }: {
  mode: Mode;
  products: Product[];
  lines: Line[];
  setLines: (lines: Line[]) => void;
  blocked: boolean;
  saving: boolean;
  confirm: (lines: Line[]) => Promise<boolean>;
  onSales: () => void;
}) {
  const sale = mode === "out";
  const [camera, setCamera] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [warning, setWarning] = useState("");
  const [rearm, setRearm] = useState(0);


  const newest = lines.at(-1);
  const scanId = useRef(0);
  const lock = useRef(false);
  useEffect(() => () => { scanId.current++; }, []);

  const busy = blocked || !!status || !!draft;
  const pairs = lines.reduce((n,l) => n + l.quantity, 0);
  const amount = lines.reduce((n,l) => n + l.quantity * (l.price ?? l.product.sellingPrice), 0);
  let catalog = products;
  let conflict = "";
  try { catalog = preview(products, lines, mode); }
  catch (err) { conflict = err instanceof Error ? err.message : "Review the list."; }
  const matches = catalog.filter(p => searchProduct(p, query));
  const controlsDisabled = busy || !!conflict;

  function fail(message: string) {
    playScanFeedback("error");
    setWarning(message);
  }

  async function add(items: Line[]) {
    const updated = [...lines, ...items];
    preview(products, updated, mode);
    setDraft(undefined);
    setWarning("");
    setQuery("");
    setLines(updated);
    playScanFeedback(mode);

  }

  function open(product?: Product, code = "", size = "", photo?: Blob, label?: ScannedLabel) {
    if (sale && !product) {
      fail("No exact match. Search for the article below or receive it in Stock In.");
      return;
    }
    if (sale && product && !getProductAvailable(product)) {
      fail(product.article + " is out of stock.");
      return;
    }
    setWarning("");
    setDraft({ product: product || newProduct(label), code, size, known: !!product, photo: sale ? undefined : photo });
  }

  async function scan(raw = "", file?: Blob, video?: HTMLVideoElement) {
    if (lock.current || controlsDisabled) return;
    lock.current = true;
    const token = ++scanId.current;
    setWarning("");
    try {
      let label = parseBarcodePayload(raw);
      let { product, size, code } = matchScan(catalog, label);
      const linked = product && code && product.barcodeSizes?.[code];
      if (product && size && (linked || label.confidence === "high")) {
        await add([{ product, size, code, quantity: 1 }]);
        return;
      }
      if (video && (!product || (!size && !sale))) {
        setStatus("Capturing box…");
        file = await snapshot(video);
      }
      if (token !== scanId.current) return;
      if (file && (!product || !size)) {
        setStatus("Reading label…");
        try {
          label = await extractProductFromImage(file, { itemType: "Box", qualityTier: "Company" },
            msg => { if (token === scanId.current) setStatus(msg); }, raw);
          ({ product, size, code } = matchScan(catalog, label));
        } catch {
          // Keep the original code and photo available for manual review.
        }
      }
      if (token !== scanId.current) return;
      if (product && size && product.barcodeSizes?.[code] === size) {
        await add([{ product, size, code, quantity: 1 }]);
      } else {
        open(product, code, size, product ? undefined : file, label);
      }
    } catch (err) {
      if (token === scanId.current) fail(err instanceof Error ? err.message : "Could not read this box.");
    } finally {
      if (token === scanId.current) { lock.current = false; setStatus(""); }
    }
  }

  function adjust(index: number, change: number) {
    const updated = lines.map((l, i) => i === index ? { ...l, quantity: l.quantity + change } : l)
      .filter(l => l.quantity > 0);
    try {
      if (change > 0) preview(products, updated, mode);
      setWarning("");
      setLines(updated);
    } catch (err) { fail(err instanceof Error ? err.message : "Check the quantity."); }
  }

  return <>
    <div className="section-heading">
      <h1>{sale ? "Stock Out" : "Stock In"}</h1>
      {sale && <button className="link" onClick={onSales}>View sales & undo</button>}
    </div>
    <div className="counter">
      <div className="panel tools">
        <div className="between"><h2>Scan a box</h2>
          <span className="count">{lines.length} {lines.length === 1 ? "entry" : "entries"} · {pairs} {pairs === 1 ? "pair" : "pairs"}</span>
        </div>
        {newest && <button className="scan-result" onClick={() => document.getElementById("queue")?.scrollIntoView({ block: "start" })}>
          <span><strong>#{newest.product.article} · {newest.product.colour || "Colour unknown"} · Size {newest.size}</strong>
          <span className="subline">MRP {newest.product.mrp ? formatINR(newest.product.mrp) : "—"} · Selling {formatINR(newest.price ?? newest.product.sellingPrice)}</span></span>
          <span className="link">Review</span></button>}
        {camera ? <>
          <CameraScanner mode={mode} active busy={controlsDisabled} rearm={rearm}
            actionLabel="Read label" hintText="Fit label in frame" overlayPrimary={newest ? newest.product.article + " · Size " + newest.size : ""}
            statusText={status} onBarcodeDetected={(code, video) => scan(code, undefined, video)}
            onCaptureFrame={file => scan("",file)}/>
          <div className="between">
            <button className="link" disabled={busy} onClick={() => setRearm(n => n+1)}>Scan same code again</button>
            <button className="btn" onClick={() => setCamera(false)}>Stop camera</button>
          </div>
        </> : <button className="scan-start" disabled={controlsDisabled} onClick={() => setCamera(true)}>
          <ScanBarcode size={49} strokeWidth={1.5}/>
          <span className="btn primary"><Camera size={19}/>Start camera</span>
          <span>Scan multiple boxes, then confirm together.</span>
        </button>}
        <div className="alternates">
          <label className="btn"><ImagePlus size={17}/>Label photo
            <input className="sr-only" type="file" accept="image/*" disabled={controlsDisabled}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void scan("",file);
                e.target.value = "";
              }}/>
          </label>
          {!sale && <button className="btn" disabled={controlsDisabled} onClick={() => open()}><Plus size={17}/>New article</button>}
        </div>
        {status && <p className="between" role="status">{status}
          <button className="link" onClick={() => {
            scanId.current++; lock.current = false; setStatus("");
          }}>Cancel</button></p>}
        {(warning || conflict) && <p role="alert" className="problem">{warning || conflict}</p>}
        <form className="lookup" onSubmit={e => { e.preventDefault(); if (query.trim()) void scan(query.trim()); }}>
          <label className="find"><Search size={17}/><input type="search" aria-label="Article or barcode"
            placeholder="Search or type barcode" value={query} onChange={e => setQuery(e.target.value)}/></label>
          <button className="btn" disabled={controlsDisabled || !query.trim()}>Scan</button>
        </form>
        {(!!query || !camera) && <div className="matches">
          {matches.map((p,i) => <button key={p.id || i} className="match" onClick={() => open(p)} disabled={controlsDisabled}>
            <Thumbnail category={p.category} url={p.photoUrl}/>
            <span><strong>{getProductDisplayName(p)}</strong><span className="subline">#{p.article} · {getProductAvailable(p)} left</span></span>
            <Plus size={17}/>
          </button>)}
          {!matches.length && <p>No matching articles</p>}
        </div>}
      </div>
      <section id="queue" className="panel queue">
        <div className="between"><h2>{sale ? "Review sale" : "Receiving list"} <small>{pairs} {pairs === 1 ? "pair" : "pairs"}</small></h2>
          {lines.length > 0 && <button className="link" disabled={busy} onClick={() => {
            if (window.confirm("Clear all unsaved scans?")) { setLines([]); setWarning(""); }
          }}>Clear list</button>}
        </div>
        {!lines.length && <div className="empty">
          <ScanBarcode size={33}/><h3>Ready for your first scan</h3>
          <p>Adjust quantities and prices before you confirm.</p>
        </div>}
        {[...lines].reverse().map((l,i) => {
          const index = lines.length - 1 - i;
          return <div key={index} className="queued">
            <div><strong>{getProductDisplayName(l.product)} · #{l.product.article}</strong>
              <div className="box-info"><b>Size {l.size}</b> · {l.product.colour || "Colour unknown"} · MRP {l.product.mrp ? formatINR(l.product.mrp) : "—"} {l.photo && " · Photo"}</div>
              <label className="sale-price">Selling ₹
                <input type="number" min="0.01" step="0.01" inputMode="decimal" disabled={busy}
                  value={(l.price ?? l.product.sellingPrice) || ""}
                  onChange={e => {
                    const price = Number(e.target.value);
                    setLines(lines.map((row,j) => j === index || (!sale && identity(row.product) === identity(l.product))
                      ? { ...row, price } : row));
                  }}/>
              </label>
            </div>
            <div className="stepper">
              <button aria-label="Decrease" disabled={busy} onClick={() => adjust(index,-1)}><Minus size={14}/></button>
              {l.quantity}
              <button aria-label="Increase" disabled={busy} onClick={() => adjust(index,1)}><Plus size={14}/></button>
            </div>
            <button className="icon" aria-label="Remove" disabled={busy} onClick={() => adjust(index,-l.quantity)}>
              {l.quantity > 1 ? <Trash2 size={16}/> : <X size={16}/>}
            </button>
          </div>;
        })}
        {!!pairs && <button className="btn primary confirm" disabled={controlsDisabled || lines.some(l => !(l.price ?? l.product.sellingPrice))} onClick={() => {
          setCamera(false);

          void confirm(lines);
        }}><Check size={19}/>{saving ? "Saving…" : (sale ? "Confirm Stock Out · " + pairs + " · " + formatINR(amount) : "Confirm Stock In · " + pairs + (pairs === 1 ? " pair" : " pairs"))}</button>}
      </section>
    </div>
    {draft && <ProductEditor initial={draft.product} busy={saving} close={() => setDraft(undefined)} scan={{...draft,mode}}
      onSave={async (product, photo, sizes, code) => {
        const selected = Object.entries(sizes || {}).filter(([,qty]) => qty > 0);
        await add(selected.map(([size, quantity],i) => ({
          product, quantity, size, photo: i === 0 ? photo : undefined, code: normalizeBarcode(code || ""),
        })));
      }}/>}
  </>;
}
