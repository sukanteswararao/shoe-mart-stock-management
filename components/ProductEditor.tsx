"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Trash2, X } from "lucide-react";
import { ChooseSticker, isolateSticker, Region } from "@/lib/stickerImage";
import { StickerPicker } from "./StickerPicker";
import { compressPhoto } from "@/lib/photo";
import { FOOTWEAR_CATEGORIES, Product } from "@/lib/types";
import { formatINR, getAvailableForSize, getProductDisplayName, normalizeBarcode, productSizes, isSize } from "@/lib/inventory";
import { extractProductFromImage, MultipleLabelsError } from "@/lib/scanner";
import { Mode, newProduct, validateProduct } from "@/lib/stock";
import { sizeCounts, checkCounts } from "@/lib/productDetails";
import { SizeMatrix, PricingSummary } from "./SizeMatrix";
import { needsRupeeCheck } from "@/lib/mrp";

function saleSizes(p:Product, counts:Record<string,number>) { return [...new Set([...Object.keys(counts),...productSizes(p).filter(s=>getAvailableForSize(p,s)>0)])]; }

export function ProductEditor({ initial, busy, close, onSave, onDelete, scan }: {
  initial: Product;
  busy: boolean;
  close: () => void;
  onSave: (product: Product, photo?: Blob, sizes?: Record<string, number>, code?: string, barcodeSize?: string) => Promise<void>;
  onDelete?: () => void;
  scan?: { mode: Mode; code: string; size: string; photo?: Blob; known: boolean; rawText?: string; sample?: boolean; issue?: string; sticker?: Blob; originalSticker?: Blob };
}) {
  const inline = scan?.mode === "in";
  const Surface = inline ? "section" : "dialog";
  const dialog = useRef<HTMLDialogElement>(null);
  const [preparing,setPreparing] = useState(false);
  const [storePhoto,setStorePhoto] = useState(!!scan?.photo);

  const [product, setProduct] = useState(initial);
  const [picker,setPicker]=useState<{file:Blob;regions:Region[]}>();
  const [photo, setPhoto] = useState(scan?.photo);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState(scan?.code || "");
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string,number>>(() =>
    sizeCounts(initial, !!scan, scan?.size));
  const sizes = saleSizes(initial, counts);
  const [size, setSize] = useState(scan?.size || "");
  const [quantity, setQuantity] = useState(1);
  const [reading, setReading] = useState("");
  const [text, setText] = useState(scan?.rawText);
  const [issue, setIssue] = useState(scan?.issue);
  const [sticker, setSticker] = useState(scan?.sticker);
  const [originalSticker,setOriginalSticker]=useState(scan?.originalSticker || scan?.sticker);
  const [stickerUrl, setStickerUrl] = useState("");
  const touched = useRef(new Set<string>());
  // A hardware scanner supplies a code, not the sticker's printed fields.
  // Use that code for its first photo only; never carry it into a new retake.
  const pendingBarcode = useRef(scan?.sticker ? "" : scan?.code || "");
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
    setProduct(newProduct()); setCode(""); setSize(""); setCounts(sizeCounts(newProduct(),true)); setText(""); setSticker(file);
    setReading("Finding sticker…");
    try { await readPhoto(await isolateSticker(file), file); }
    catch(error) {
      if(error instanceof ChooseSticker) setPicker({file,regions:error.regions});
      else setIssue("Try a clearer sticker photo.");
    } finally {setReading("");}
  }

  async function readPhoto(file:Blob, original?:Blob) {
    if (!scan) return;
    touched.current.clear();
    setPhoto(file);
    setSticker(file);
    setProduct(newProduct()); setSize(""); setCode(""); setCounts(sizeCounts(newProduct(),true));
    setReading("Reading sticker...");
    setError("");
    setIssue("");
    setText("");
    try {
      const hardwareCode = pendingBarcode.current;
      pendingBarcode.current = "";
      const label = await extractProductFromImage(file, { itemType: product.itemType, qualityTier: product.qualityTier }, setReading, hardwareCode, original);

      setText(label.rawText);
      touched.current.clear();
      const next = newProduct(label);
      setProduct(next);
      setCounts(sizeCounts(next,true,label.size));
      setSize(label.size && isSize(label.size) ? label.size : "");
      setCode(label.barcode || "");
    } catch(error) {
      if(error instanceof MultipleLabelsError) {
        setPicker({file:original||file,regions:[]});
        return;
      }
      setIssue(error instanceof Error ? error.message : "Could not read the sticker. Retry with a clear photo or enter the details.");
    } finally {
      setReading("");
    }
  }

  function field(key: "article" | "brand" | "company" | "nickname" | "colour" | "model" |
    "sellingPrice" | "mrp" | "purchasePrice" | "gstRate", title: string) {
    const price = typeof product[key] === "number" || key === "gstRate";
    return <label>{title}<input className="field" type={price ? "number" : "text"}
      min={key === "sellingPrice" ? 0.01 : price ? 0 : undefined} max={key==="gstRate"?100:undefined} step={price ? "0.01" : undefined}
      inputMode={price ? "decimal" : undefined} required={key === "article" || key === "sellingPrice"}
      value={price && !product[key] ? "" : (product[key] ?? "")} placeholder={price ? "0" : ""}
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
      if (!sale) { checkCounts(counts); p.sizeOptions = Object.keys(counts); p.gstRate = p.gstRate ?? 0; }
      if (!scan) {
        if (p.itemType==="Loose" && p.model.trim() && initial.model === initial.article) p.article=p.model.trim();
        if (p.itemType==="Box" && p.company!==initial.company && initial.brand===initial.company) p.brand=p.company;
        p.stock = { ...product.stock };
        for (const s of new Set([...Object.keys(p.stock), ...Object.keys(counts), ...Object.keys(p.sold)])) p.stock[s] = (counts[s] || 0) + (p.sold[s] || 0);
      } else if (sale && (!isSize(size) || quantity < 1)) {
        throw Error("Enter the size and number of pairs.");
      }
      if (inline && !Object.values(counts).some(n=>n>0)) throw Error("Enter at least one pair.");
      validateProduct(p);
      setPreparing(true);
      const thumbnail = photo && (!inline || storePhoto) ? await compressPhoto(photo) : undefined;
      await onSave(p, thumbnail, sale ? { [size]: quantity } : counts, normalizeBarcode(code),size);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the article details.");
    } finally { setPreparing(false); }
  }

  return <Surface className={inline ? "editor inline-review" : "editor"} ref={dialog} aria-label="Article details" onCancel={e => {
    e.preventDefault(); if (!busy) close();
  }}>
    {picker && <StickerPicker {...picker} cancel={()=>setPicker(undefined)} accept={file=>{const original=picker.file;setPicker(undefined);void readPhoto(file,original);}}/>}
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
              <strong>{scan.sample ? "Preview only · Stock unchanged" : sticker ? "Check the sticker details" : "Scan the whole sticker"}</strong>
              {sticker ? <p>{product.company || "Company?"} · {product.article ? "#"+product.article : product.model || "Article?"} · {product.colour || "Colour?"}<br/>
                Size {size || "?"} · MRP {product.mrp ? formatINR(product.mrp) : "?"}</p> :
                <p>Include the brand, article, size and MRP. No barcode needed.</p>}
              {text && <details><summary>Text read from sticker</summary><pre>{text}</pre></details>}
            </>}
          </div>
        </div>}
        {issue && <p role="alert" className="problem">{issue}</p>}
        {sticker && !sale && !reading && !issue && missing.length > 0 && <p className="problem">Check {missing.join(", ")} against the sticker.</p>}
        {sticker && !sale && !reading && needsRupeeCheck(product.mrp) && !touched.current.has("mrp") && <p className="problem">Check the MRP digits after ₹. The rupee symbol is not a 1.</p>}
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
            : <>{field("company","Company *")}{field("article","Article number *")}{field("model","Model name / number")}</>)}
          {sale && <label>Size *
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
          {sale && <label>Pairs *
            <input type="number" className="field" required min="1" inputMode="numeric"
              max={sale && size ? getAvailableForSize(product,size) : undefined}
              value={quantity || ""} onChange={e => setQuantity(Number(e.target.value))}/>
          </label>}
          {!sale && !scan?.sample && <>{field("gstRate","GST % (included)")}{field("purchasePrice","Purchase price ₹")}{field("sellingPrice","Retail selling price ₹ *")}</>}
        </fieldset>
        {!scan && <details><summary>More details</summary>
          <div className="form-grid">
            {select("category","Category", FOOTWEAR_CATEGORIES)}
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
        {inline && !scan?.sample && !product.article && product.model && <button type="button" className="btn" onClick={()=>setProduct(p=>({...p,article:p.model.trim()}))}>Use model name as article</button>}
        {!sale && !scan?.sample && <><SizeMatrix counts={counts} setCounts={setCounts}/><PricingSummary product={product} counts={counts}/></>}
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
