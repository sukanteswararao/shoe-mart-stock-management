"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Minus, Plus, ScanBarcode, Search, Trash2, X } from "lucide-react";
import { formatINR, getAvailableForSize, getProductAvailable, getProductDisplayName, normalizeBarcode } from "@/lib/inventory";
import { parseBarcodePayload, playScanFeedback } from "@/lib/labelParser";
import { extractProductFromImage, MultipleLabelsError } from "@/lib/scanner";
import { identity, Line, matchScan, matchSticker, Mode, newProduct, preview, searchProduct } from "@/lib/stock";
import { Product, ScannedLabel } from "@/lib/types";
import { Checkout } from "./Checkout";
import { VisionStatus } from "./VisionStatus";
import { captureSticker, ChooseSticker, isolateSticker, Region } from "@/lib/stickerImage";
import { StickerPicker } from "./StickerPicker";
import { CameraScanner } from "./CameraScanner";
import { ProductEditor } from "./ProductEditor";
import { Thumbnail } from "./Sneaker";
import "./sticker.css";

type Draft = { product: Product; code: string; size: string; known: boolean; rawText?: string; issue?: string; sticker?: Blob; originalSticker?: Blob; sample?: boolean; photo?: Blob };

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
  const [picker,setPicker]=useState<{file:Blob;regions:Region[]}>();
  const [saved,setSaved] = useState<Line[]>([]);
  const [checkout,setCheckout] = useState(false);
  const [loose,setLoose] = useState(false);
  const [camera, setCamera] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [warning, setWarning] = useState("");
  const [rearm, setRearm] = useState(0);
  const [scanGun, setScanGun] = useState(false);
  const lookup = useRef<HTMLInputElement>(null);


  const newest = lines.at(-1);
  const scanId = useRef(0);
  const lock = useRef(false);
  useEffect(() => () => { scanId.current++; }, []);

  const busy = !!picker || checkout || blocked || !!status || !!draft;
  const pairs = lines.reduce((n,l) => n + l.quantity, 0);
  const amount = lines.reduce((n,l) => n + l.quantity * (l.price ?? l.product.sellingPrice), 0);
  let catalog = products;
  let conflict = "";
  try { catalog = preview(products, lines, mode); }
  catch (err) { conflict = err instanceof Error ? err.message : "Review the list."; }
  const matches = catalog.filter(p => (loose ? p.itemType==="Loose" : p.itemType==="Box") && searchProduct(p, query));
  const controlsDisabled = busy || !!conflict;
  useEffect(()=>{
    if(scanGun && !controlsDisabled && !loose) lookup.current?.focus();
  },[scanGun,controlsDisabled,loose]);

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
    setSaved([]);
    setLines(updated);
    if (camera) document.getElementById("scanner")?.scrollIntoView({block:"start"});
    playScanFeedback(mode);

  }

  function open(product?: Product, code = "", size = "", photo?: Blob, label?: ScannedLabel, issue?: string, sample = false, originalSticker?:Blob) {
    if (sale && !product) {
      fail("No exact match. Search for the article below or receive it in Stock In.");
      return;
    }
    if (sale && product && size && getAvailableForSize(product,size) < 1) {
      fail(product.article + " · Size " + size + " is out of stock.");
      return;
    }
    if (sale && product && !getProductAvailable(product)) {
      fail(product.article + " is out of stock.");
      return;
    }
    setWarning("");
    setDraft({ product: product || newProduct(label), code, size, known: !!product, rawText: label?.rawText, sample, issue, sticker: photo, originalSticker, photo: sale || product || sample ? undefined : photo });
  }

  async function scan(raw = "", file?: Blob, video?: HTMLVideoElement, sample = false, cropped = false, zoom=1, originalSticker?:Blob) {
    if (lock.current || blocked || conflict || draft || checkout || (picker && !cropped)) return;
    lock.current = true;
    const token = ++scanId.current;
    setWarning("");
    try {
      if (sample) {
        setStatus("Opening sample sticker...");
        const response = await fetch("/sample-sticker.jpg");
        if (!response.ok) throw Error("Sample unavailable.");
        file = await response.blob();
      }
      let issue = "";
      let label = parseBarcodePayload(raw);
      let { product, size, code } = matchScan(catalog, label);
      const linked = product && code && product.barcodeSizes?.[code];
      if (sale && product && size && (linked || label.confidence === "high")) {
        await add([{ product, size, code, quantity: 1 }]);
        return;
      }
      if (video && (!product || !sale || !size)) {
        setStatus("Capturing box…");
        file = await captureSticker(video,zoom);
      }
      if (token !== scanId.current) return;
      if (file) {
        originalSticker ||= file;
        if (!cropped && !sample) {
          setStatus("Finding the sticker…");
          try { file = await isolateSticker(file); }
          catch (error) {
            if(token===scanId.current && error instanceof ChooseSticker) {
              setPicker({file,regions:error.regions});
              return;
            }
            throw error;
          }
          if(token!==scanId.current) return;
        }
        setStatus("Reading label.");
        try {
          label = await extractProductFromImage(file, { itemType: "Box", qualityTier: "Company" },
            msg => { if (token === scanId.current) setStatus(msg); }, raw, originalSticker);
          const fresh = matchSticker(sample ? [] : catalog, label);
          product = fresh.product; size = fresh.size; code = fresh.code;
          if (fresh.conflict) issue = "Barcode belongs to another article. Review this sticker; the old barcode is not linked.";
          if (label.confidence!=="high" || !label.company || !(label.article||label.model) || !label.colour || !label.size || !label.mrp)
            issue += " Some details could not be read. Check the current sticker.";
          if(!label.company) issue += " Company not visible: enter the actual brand, or Unbranded if there is none.";
          if(!label.mrp) issue += " MRP could not be confirmed. Enter the printed price manually.";
          else if(!label.article && label.model && !sale)
            issue += " No article code printed. Use the model name or enter your own article.";
          if (!sale) {
            // Populate only from the current photo. Saved commercial fields
            // are usable only for an exact company/article/colour match.
            const current = newProduct(label);
            const item = product ? {...product, company:current.company, article:current.article,
              colour:current.colour, mrp:current.mrp, model:current.model || product.model,
              sizeOptions:product.sizeOptions, sellingPrice:product.sellingPrice} : current;
            setDraft({product:item, code, size, known:!!product, rawText:label.rawText,
              issue, sample, sticker:file, originalSticker, photo:sample||product?undefined:file});
            return;
          }
        } catch(error) {
          if(error instanceof MultipleLabelsError && token===scanId.current && !sample) {
            // The cloud reader also checks for multiple stickers. Let the
            // user draw a tighter crop rather than opening an empty form.
            setPicker({file:originalSticker||file,regions:[]});
            return;
          }
          issue = error instanceof Error ? error.message : "Could not read sticker. Retake or enter the details.";
          product = undefined; size = ""; code = ""; label = {source:"ocr", confidence:"low"};
        }
      }
      if (token !== scanId.current) return;
      if (product && size && !issue && sale && product.barcodeSizes?.[code] === size) {
        await add([{ product, size, code, quantity: 1 }]);
      } else {
        open(product, code, size, file, label, issue, sample, originalSticker);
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
      <h1>{sale ? "Sell" : "Scan In"}</h1>
      {sale && <button className="link" onClick={onSales}>View sales & undo</button>}
    </div>
    <div className="counter">
      <div className="panel tools" id="scanner">
        {sale && <div className="alternates">{["Box","Loose"].map((name,i)=>
          <button className={"btn "+(loose===!!i?"primary":"")} key={name} disabled={busy}
            onClick={()=>{setLoose(!!i); setCamera(false); setScanGun(false); setQuery("");setWarning("");}}>{name}</button>)}</div>}
        {!loose && <>
        <div className="between tool-heading"><h2>{sale ? "Scan a box" : "Scan a sticker"}</h2>
          <span className="count">{lines.length} {lines.length === 1 ? "entry" : "entries"} · {pairs} {pairs === 1 ? "pair" : "pairs"}</span>
        </div>
        <div className="mb-3"><VisionStatus/></div>
        {newest && !camera && !draft && !status && <button className="scan-result" onClick={() => document.getElementById("queue")?.scrollIntoView({ block: "start" })}>
          <span><small className="subline">Last added to batch</small><strong>#{newest.product.article} · {newest.product.colour || "Colour unknown"} · Size {newest.size}</strong>
          <span className="subline">MRP {newest.product.mrp ? formatINR(newest.product.mrp) : "—"} · Selling {formatINR(newest.price ?? newest.product.sellingPrice)}</span></span>
          <span className="link">Review</span></button>}
        {camera ? <>
          <CameraScanner mode={mode} active busy={controlsDisabled} rearm={rearm}
            actionLabel="Read sticker" hintText="Fit the whole sticker" overlayPrimary={undefined}
            statusText={status} onBarcodeDetected={(code, video, zoom) => scan(code, undefined, video, false, false, zoom)}
            onCaptureFrame={file => scan("",file)}/>
          <div className="between">
            {sale ? <button className="link" disabled={busy} onClick={() => setRearm(n => n+1)}>Scan same code again</button> : <span className="subline">Fit one full sticker in the frame</span>}
            <button className="btn" onClick={() => setCamera(false)}>Stop camera</button>
          </div>
        </> : !draft && <button className="scan-start" disabled={controlsDisabled} onClick={() => {setScanGun(false);setCamera(true);}}>
          <ScanBarcode size={49} strokeWidth={1.5}/>
          <span className="btn primary"><Camera size={19}/>Start camera</span>
          <span>{sale ? "Scan multiple boxes, then confirm together." : "Show the whole sticker and tap Read sticker."}</span>
        </button>}
        {!sale && draft && <ProductEditor initial={draft.product} busy={saving || blocked} close={() => setDraft(undefined)} scan={{...draft,mode}}
          onSave={async (product,photo,sizes,code,detectedSize)=>{
            const existing = catalog.find(p=>identity(p)===identity(product));
            const item = existing ? {...existing, mrp:product.mrp, purchasePrice:product.purchasePrice,
              sellingPrice:product.sellingPrice, gstRate:product.gstRate, sizeOptions:product.sizeOptions,
              model:product.model || existing.model} : {...product,id:""};
            const selected=Object.entries(sizes || {}).filter(([,q])=>q>0);
            const barcodeSize = detectedSize && selected.some(([s])=>s===detectedSize) ? detectedSize : selected.length===1 ? selected[0][0] : "";
            await add(selected.map(([size,quantity],i)=>({product:item,photo:i===0?photo:undefined,size,quantity,
              code:size===barcodeSize?normalizeBarcode(code || ""):"",price:product.sellingPrice})));
          }}/>}
        {!draft && <>
        {!sale && <div className="sticker-actions">
          <label className="btn primary"><Camera size={17}/>Take sticker photo
            <input className="sr-only" type="file" capture="environment" accept="image/*" disabled={controlsDisabled}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void scan("",file);
                e.target.value = "";
              }}/>
          </label>
          <button className="link" disabled={controlsDisabled} onClick={() => void scan("",undefined,undefined,true)}>Try sample sticker</button>
        </div>}
        <div className="alternates">
          <label className="btn"><ImagePlus size={17}/>Upload sticker
            <input className="sr-only" type="file" accept="image/*" disabled={controlsDisabled}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void scan("",file);
                e.target.value = "";
              }}/>
          </label>
          {!sale && <button className="btn" disabled={controlsDisabled} onClick={() => open()}><Plus size={17}/>New article</button>}
          <button type="button" className={"btn "+(scanGun?"primary":"")} aria-pressed={scanGun} disabled={controlsDisabled}
            onClick={()=>{setCamera(false);setQuery("");setScanGun(!scanGun);if(!scanGun)lookup.current?.focus();}}><ScanBarcode size={17}/>{scanGun?"Barcode scanner on":"Barcode scanner"}</button>
        </div>
        </>}
        </>}
        {status && <p className="between" role="status">{status}
          <button className="link" onClick={() => {
            scanId.current++; lock.current = false; setStatus("");
          }}>Cancel</button></p>}
        {(warning || conflict) && <p role="alert" className="problem">{warning || conflict}</p>}
        {!draft && scanGun && !loose && <p className="subline" role="status">Scan a barcode with your connected pen (Enter suffix). New codes need a sticker photo.</p>}
        {!draft && <form className="lookup" onSubmit={e => { e.preventDefault(); const code=query.trim(); if (code && !loose) {if(scanGun)setQuery("");void scan(code);} }}>
          <label className="find"><Search size={17}/><input ref={lookup} type={scanGun?"text":"search"} inputMode={scanGun?"none":"search"} autoComplete="off" aria-label="Article or barcode"
            placeholder={loose ? "Search model or price" : "Search article or barcode"} value={query} onChange={e => setQuery(e.target.value)}/></label>
          {!loose && <button className="btn" disabled={controlsDisabled || !query.trim()}>Scan</button>}
        </form>}
        {!draft && (!!query || !camera) && <div className={loose ? "photo-grid" : "matches"}>
          {matches.map((p,i) => <button key={p.id || i} className="match" onClick={() => open(p)} disabled={controlsDisabled}>
            <Thumbnail category={p.category} url={p.photoUrl}/>
            <span><strong>{getProductDisplayName(p)}</strong>
              <span className="subline">{loose ? formatINR(p.mrp) : "#"+p.article} · {p.colour} · {getProductAvailable(p)} left</span></span>
            {!loose && <Plus size={17}/>}
          </button>)}
          {!matches.length && <p>No matching articles</p>}
        </div>}
      </div>
      <section id="queue" className="panel queue">
        <div className="between"><h2>{sale ? "Current bill" : "Pending stock"} <small>{pairs} {pairs === 1 ? "pair" : "pairs"}</small></h2>
          {lines.length > 0 && <button className="link" disabled={busy} onClick={() => {
            if (window.confirm("Clear all unsaved scans?")) { setLines([]); setWarning(""); }
          }}>Clear list</button>}
        </div>
        {!lines.length && !!saved.length && <div className="saved-pairs" role="status">
          <strong><Check size={18}/> Saved to stock · {saved.reduce((n,l)=>n+l.quantity,0)} pairs</strong>
          {saved.map((l,i)=><div key={i}>
            <b>{l.product.company} #{l.product.article}</b> · {l.product.colour} · Size {l.size} × {l.quantity} · {formatINR(l.product.mrp)}
          </div>)}
        </div>}
        {!lines.length && !saved.length && <div className="empty">
          <ScanBarcode size={33}/><h3>Ready for your first scan</h3>
          <p>Adjust quantities and prices before you confirm.</p>
        </div>}
        {[...lines].reverse().map((l,i) => {
          const index = lines.length - 1 - i;
          return <div key={index} className="queued">
            <div><strong>{getProductDisplayName(l.product)} · #{l.product.article}</strong>
              <div className="box-info"><b>Size {l.size}</b> · {l.product.colour || "Colour unknown"} · MRP {l.product.mrp ? formatINR(l.product.mrp) : "—"} {l.photo && " · Photo"}</div>
              {sale && <div className="box-info">{getAvailableForSize(l.product,l.size)} available before this line</div>}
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

          if (sale) setCheckout(true); else void confirm(lines).then(ok=>{if(ok) setSaved(lines);});
        }}><Check size={19}/>{saving ? "Saving…" : (sale ? "Review sale · " + pairs + " · " + formatINR(amount) : "Confirm Stock In · " + pairs + (pairs === 1 ? " pair" : " pairs"))}</button>}
      </section>
    </div>
    {picker && <StickerPicker {...picker} cancel={()=>setPicker(undefined)} accept={file=>{
      setPicker(undefined);
      void scan("",file,undefined,false,true,1,picker.file);
    }}/>}
    {checkout && <Checkout lines={lines} saving={saving} confirm={confirm} close={()=>setCheckout(false)}/>}
    {sale && draft && <ProductEditor initial={draft.product} busy={saving} close={() => setDraft(undefined)} scan={{...draft,mode}}
      onSave={async (product, photo, sizes, code) => {
        const selected = Object.entries(sizes || {}).filter(([,qty]) => qty > 0);
        await add(selected.map(([size, quantity],i) => ({
          product, quantity, size, photo: i === 0 ? photo : undefined, code: normalizeBarcode(code || ""),
        })));
      }}/>}
  </>;
}
