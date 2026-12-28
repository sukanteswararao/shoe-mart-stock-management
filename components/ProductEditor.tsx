"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Trash2, X } from "lucide-react";
import { ChooseSticker, isolateSticker, Region } from "@/lib/stickerImage";
import { StickerPicker } from "./StickerPicker";
import { compressPhoto } from "@/lib/photo";
import { FOOTWEAR_CATEGORIES, Product } from "@/lib/types";
import { formatINR, getAvailableForSize, getProductDisplayName, normalizeBarcode, productSizes, isSize } from "@/lib/inventory";
import { extractProductFromImage } from "@/lib/scanner";
import { Mode, newProduct, validateProduct } from "@/lib/stock";

export function ProductEditor({ initial, busy, close, onSave, onDelete, scan }: {
  initial: Product;
  busy: boolean;
  close: () => void;
  onSave: (product: Product, photo?: Blob, sizes?: Record<string, number>, code?: string) => Promise<void>;
  onDelete?: () => void;
  scan?: { mode: Mode; code: string; size: string; photo?: Blob; known: boolean; rawText?: string; sample?: boolean; issue?: string; sticker?: Blob; originalSticker?: Blob };
}) {
  const inline = scan?.mode === "in";
  const Surface = inline ? "section" : "dialog";
  const dialog = useRef<HTMLDialogElement>(null);
  const [preparing,setPreparing] = useState(false);
  const [storePhoto,setStorePhoto] = useState(false);
  const sizes = productSizes(initial);
  if (scan?.size && !sizes.includes(scan.size)) sizes.push(scan.size);
  const [product, setProduct] = useState(initial);
  const [picker,setPicker]=useState<{file:Blob;regions:Region[]}>();
  const [photo, setPhoto] = useState(scan?.photo);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState(scan?.code || "");
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string,number>>(() =>
    Object.fromEntries(sizes.map(s => [s, scan ? Number(s === scan.size) : getAvailableForSize(initial,s)])));
  const [size, setSize] = useState(scan?.size || "");
  const [quantity, setQuantity] = useState(1);
  const [reading, setReading] = useState("");
  const [text, setText] = useState(scan?.rawText);
  const [issue, setIssue] = useState(scan?.issue);
  const [sticker, setSticker] = useState(scan?.sticker);
  const [originalSticker,setOriginalSticker]=useState(scan?.originalSticker || scan?.sticker);
  const [stickerUrl, setStickerUrl] = useState("");
  const touched = useRef(new Set<string>());
  const sale = scan?.mode === "out";
  const missing = [!product.company && "company", !product.article && "article", !product.colour && "colour", !size && "size", !product.mrp && "MRP"].filter(Boolean);

  useEffect(() => {
    const el = dialog.current!;
    if (inline) {
      el.scrollIntoView({block:"start"});
      return;
    }
    el.showModal();
    return () => el.close();
  }, [inline]);

  useEffect(() => {
    if (!photo) return;
    const preview = URL.createObjectURL(photo);
    const id = window.setTimeout(() => setUrl(preview), 0);
    return () => { window.clearTimeout(id); URL.revokeObjectURL(preview); };
  }, [photo]);

  useEffect(() => {
    if (!sticker) return;
    const preview = URL.createObjectURL(sticker);
    const id = window.setTimeout(() => setStickerUrl(preview), 0);
    return () => { window.clearTimeout(id); URL.revokeObjectURL(preview); };
  }, [sticker]);

  async function choosePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if(!scan) return setPhoto(file);
    if (reading) return;
    setOriginalSticker(file);
    setReading("Finding sticker…");
    try { await readPhoto(await isolateSticker(file)); }
    catch(error) {
      if(error instanceof ChooseSticker) setPicker({file,regions:error.regions});
      else setIssue("Try a clearer sticker photo.");
    } finally {setReading("");}
  }

  async function readPhoto(file:Blob) {
    if (!scan) return;
    setPhoto(file);
    setSticker(file);
    setReading("Reading sticker...");
    setError("");
    setIssue("");
    setText("");
    try {
      const label = await extractProductFromImage(file, { itemType: product.itemType, qualityTier: product.qualityTier }, setReading);
      const values = newProduct(label);
      setText(label.rawText);
      const changed = touched.current;
      const next = { ...product };
      for (const key of ["brand", "company", "article", "model", "colour", "mrp", "sellingPrice", "purchasePrice", "category"] as const) {
        if (!changed.has(key) && !(key === "brand" && changed.has("company"))) Object.assign(next, { [key]: values[key] });
      }
      setProduct(next);
      if (!changed.has("size")) setSize(label.size && isSize(label.size) ? label.size : "");
      if (!changed.has("code")) setCode(label.barcode || (scan.sticker ? "" : scan.code));
    } catch {
      setIssue("Could not read the sticker. Retry with a clear photo or enter the details.");
    } finally {
      setReading("");
    }
  }

  function field(key: "article" | "brand" | "company" | "nickname" | "colour" | "model" |
    "sellingPrice" | "mrp" | "purchasePrice", title: string) {
    const price = typeof product[key] === "number";
    return <label>{title}<input className="field" type={price ? "number" : "text"}
      min={key === "sellingPrice" ? 0.01 : price ? 0 : undefined} step={price ? "0.01" : undefined}
      inputMode={price ? "decimal" : undefined} required={key === "article" || key === "sellingPrice"}
      value={price && !product[key] ? "" : product[key]} placeholder={price ? "0" : ""}
      onChange={e => {
        touched.current.add(key);
        const value = price ? Number(e.target.value) : e.target.value;
        const next = { ...product, [key]: value };
        if (key === "company" && scan) next.brand = String(value);
        if (key === "mrp" && scan && !touched.current.has("sellingPrice") && product.sellingPrice === product.mrp)
          next.sellingPrice = Number(value);
        setProduct(next);
      }}/>
    </label>;
  }

  function select(key: "category" | "itemType" | "qualityTier", title: string, values: readonly string[]) {
    return <label>{title}<select value={product[key]} className="field"
      onChange={e => { touched.current.add(key); setProduct({ ...product, [key]: e.target.value }); }}>
      {values.map(s => <option key={s}>{s}</option>)}
    </select></label>;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reading || preparing || scan?.sample) return;
    setError("");
    try {
      const p = { ...product };
      if (inline && (!p.company.trim() || !p.article.trim() || !p.colour.trim() || p.mrp <= 0))
        throw Error("Check company, article, colour and MRP.");
      if (!p.company.trim()) p.company = p.brand.trim() || (p.itemType === "Loose" ? "Loose" : "General");
      if (!scan) {
        if (p.itemType==="Loose" && p.model.trim() && initial.model === initial.article) p.article=p.model.trim();
        if (p.itemType==="Box" && p.company!==initial.company && initial.brand===initial.company) p.brand=p.company;
        p.stock = { ...product.stock };
        for (const s of sizes) p.stock[s] = counts[s] + (p.sold[s] || 0);
      } else if (!isSize(size) || quantity < 1) {
        throw Error("Enter the size and number of pairs.");
      }
      validateProduct(p);
      setPreparing(true);
      const thumbnail = photo && (!inline || storePhoto) ? await compressPhoto(photo) : undefined;
      await onSave(p, thumbnail, scan ? { [size]: quantity } : counts, normalizeBarcode(code));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the article details.");
    } finally { setPreparing(false); }
  }

  return <Surface className={inline ? "editor inline-review" : "editor"} ref={dialog} aria-label="Article details" onCancel={e => {
    e.preventDefault(); if (!busy) close();
  }}>
    {picker && <StickerPicker {...picker} cancel={()=>setPicker(undefined)} accept={file=>{setPicker(undefined);void readPhoto(file);}}/>}
    <form onSubmit={submit}>
      <div className="editor-head">
        <h2>{!scan ? "Edit article" : scan.sample ? "Sample sticker" : sale ? "Choose pairs to sell" : "Review sticker"}</h2>
        <button type="button" aria-label="Close" className="icon" onClick={close} disabled={busy}><X size={20}/></button>
      </div>
      <div className="editor-body">
        {scan && !sale && <div className="sticker-panel">
          {sticker && stickerUrl && <a href={stickerUrl} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={stickerUrl} alt="Scanned sticker"/>
          </a>}
          <div>
            {reading ? <strong role="status">{reading}</strong> : <>
              <strong>{scan.sample ? "Preview only · Stock unchanged" : scan.known ? getProductDisplayName(product) : sticker ? "Check the sticker details" : "Scan the whole sticker"}</strong>
              {sticker ? <p>{product.company || "Company?"} · #{product.article || "?"} · {product.colour || "Colour?"}<br/>
                Size {size || "?"} · MRP {product.mrp ? formatINR(product.mrp) : "?"}</p> :
                <p>Include the brand, article, size and MRP. No barcode needed.</p>}
              {text && <details><summary>Text read from sticker</summary><pre>{text}</pre></details>}
            </>}
          </div>
        </div>}
        {issue && <p role="alert" className="problem">{issue}</p>}
        {sticker && !sale && !reading && !issue && missing.length > 0 && <p className="problem">Check {missing.join(", ")} against the sticker.</p>}
        {sticker && !sale && !!product.mrp && product.mrp < 100 && <p className="problem">Low MRP. Check all digits on the sticker before adding.</p>}
        {sale && <strong>{getProductDisplayName(product)} · #{product.article} · {product.colour}</strong>}
        {!sale && !scan?.sample && <div className="photo">
          {photo && photo !== sticker && url &&
            /* eslint-disable-next-line @next/next/no-img-element */
            <img alt="Article preview" src={url}/>}
          {!photo && product.photoUrl &&
            /* eslint-disable-next-line @next/next/no-img-element */
            <img alt="Article preview" src={product.photoUrl}/>}
          <label className="btn"><Camera size={17}/>{scan ? (sticker ? "Retake sticker" : "Scan sticker") : "Take photo"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={!!reading} onChange={choosePhoto}/>
          </label>
          <label className="link">Gallery<input className="sr-only" type="file" accept="image/*"
            disabled={!!reading} onChange={choosePhoto}/></label>
          {sticker && inline && <button type="button" className="link" disabled={!!reading} onClick={()=>setPicker({file:originalSticker || sticker,regions:[]})}>Crop</button>}
          {photo && inline && <label className="toggle"><input type="checkbox" checked={storePhoto} onChange={e=>setStorePhoto(e.target.checked)}/> Save photo</label>}
          {photo && !inline && <button type="button" aria-label="Discard photo" className="icon" disabled={!!reading} onClick={() => setPhoto(undefined)}><X size={15}/></button>}
        </div>}
        {sale && <div className="scan-details">MRP {product.mrp ? formatINR(product.mrp) : "—"} · {size ? getAvailableForSize(product,size)+" left in size "+size : "Select a size"}</div>}
        <fieldset className="form-grid" disabled={!!reading || scan?.sample}>
          {!sale && (product.itemType === "Loose"
            ? field("model","Model name")
            : <>{field("company","Company *")}{field("article","Article number *")}{inline && field("model","Model name (optional)")}</>)}
          {scan && <label>Size *
            <select className="field" required value={size} onChange={e => { touched.current.add("size"); setSize(e.target.value); }}>
              <option value="">Select size</option>
              {sizes
                .filter(s => !sale || getAvailableForSize(product,s) > 0)
                .map(s => <option key={s} value={s}>{s}{sale ? " · " + getAvailableForSize(product,s) + " left" : ""}</option>)}
            </select>
          </label>}
          {!sale && <>
            {field("mrp","MRP ₹")}
            {field("colour","Colour")}
          </>}
          {scan && <label>Pairs *
            <input type="number" className="field" required min="1" inputMode="numeric"
              max={sale && size ? getAvailableForSize(product,size) : undefined}
              value={quantity || ""} onChange={e => setQuantity(Number(e.target.value))}/>
          </label>}
          {!sale && !scan?.sample && <>{field("purchasePrice","Purchase price ₹")}{field("sellingPrice","Selling price ₹ *")}</>}
        </fieldset>
        {!scan && <details><summary>More details</summary>
          <div className="form-grid">
            {product.itemType === "Box" && field("model","Product name")}{select("category","Category", FOOTWEAR_CATEGORIES)}
            {field("nickname","Nickname")}{field("brand","Brand")}
            {select("qualityTier","Quality",["Company","Normal"])}
          </div>
        </details>}
        {scan && !sale && !scan.sample && <details><summary>Barcode (optional)</summary>
          <label>Barcode <input className="field" value={code} onChange={e => { touched.current.add("code"); setCode(e.target.value); }}/></label>
        </details>}
        {!scan && product.barcodes.map(b => <div className="code-row" key={b}>
          <span>{b}</span>
          <select className="field" aria-label={"Size for " + b} value={product.barcodeSizes?.[b] || ""}
            onChange={e => setProduct({ ...product, barcodeSizes: { ...product.barcodeSizes, [b]: e.target.value } })}>
            <option value="">Ask size</option>{sizes.map(s => <option key={s} value={s}>Size {s}</option>)}
          </select>
          <button type="button" className="icon" aria-label="Unlink barcode" onClick={() => {
            const links = { ...product.barcodeSizes };
            delete links[b];
            const boxes = { ...product.boxDetails };
            delete boxes[b];
            setProduct({ ...product, barcodeSizes: links, boxDetails: boxes, barcodes: product.barcodes.filter(x => x !== b) });
          }}><X size={16}/></button>
        </div>)}
        {!scan && <>
          <h3>Available pairs by size</h3>
          <div className="size-grid">{sizes.map(s => <label key={s}>
            {s}<input className="field" aria-label={"Size " + s} type="number" inputMode="numeric"
              min="0" value={counts[s] || ""} placeholder="0"
              onChange={e => setCounts({ ...counts, [s]: Number(e.target.value) })}/>
          </label>)}</div>
        </>}
      </div>
      <div className="editor-foot">
        {error && <p role="alert" className="problem">{error}</p>}
        {onDelete && <button disabled={busy} type="button" onClick={onDelete} className="icon danger" aria-label="Delete article"><Trash2 size={19}/></button>}
        <button type="button" className="btn" onClick={close} disabled={busy}>{scan?.sample ? "Close example" : "Cancel"}</button>
        {!scan?.sample && <button className="btn primary" disabled={busy || !!reading || preparing}><Check size={18}/>{busy ? "Saving…" : scan ? "Add to list" : "Save changes"}</button>}
      </div>
    </form>
  </Surface>;
}
