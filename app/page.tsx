"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ArrowDownLeft, ArrowUpRight, LayoutGrid, MessageCircle, ReceiptText, RefreshCw, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Product, Sale } from "@/lib/types";
import { commitBatch, readStore, removeProduct, reviseSale, saveProduct } from "@/lib/store";
import { identity, Line, Mode } from "@/lib/stock";
import { LedgerView } from "@/components/LedgerView";
import { LooseEntry } from "@/components/LooseEntry";
import { Counter } from "@/components/Counter";
import { ProductEditor } from "@/components/ProductEditor";
import { SalesHistoryView } from "@/components/SalesHistoryView";
import { WhatsAppReportSheet } from "@/components/WhatsAppReportSheet";
import { ShopAssistant } from "@/components/ShopAssistant";

const tabs = [
  ["inventory", "Stock", LayoutGrid], ["in", "Scan In", ArrowDownLeft],
  ["loose", "Photo +", Camera], ["out", "Sell", ArrowUpRight], ["sales", "Bills & Reports", ReceiptText],
] as const;

export default function Home() {
  const [tab, setTab] = useState<typeof tabs[number][0]>("inventory");
  const [{ products, sales }, setStore] = useState<{products: Product[]; sales: Sale[]}>({ products: [], sales: [] });
  const [queues, setQueues] = useState<Record<Mode, Line[]>>({ in: [], out: [] });
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState(false);
  const [editing, setEditing] = useState<Product>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const epoch = useRef(0);
  const writing = useRef(false);

  const refresh = useCallback(async () => {
    const token = ++epoch.current;
    try {
      const data = await readStore();
      if (token === epoch.current) {
        setStore(data);
        setOffline(false);
      }
    } catch {
      if (token === epoch.current) setOffline(true);
    } finally {
      if (token === epoch.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer = window.setTimeout(refresh, 0);
    function schedule() {
      window.clearTimeout(timer);
      if (!writing.current) timer = window.setTimeout(refresh, 250);
    }
    window.addEventListener("online", schedule);
    window.addEventListener("focus", schedule);
    const channel = supabase.channel("shop-stock")
      .on("postgres_changes", { event: "*", schema: "public", table: "products" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, schedule)
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", schedule);
      window.removeEventListener("focus", schedule);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!queues.in.length && !queues.out.length && !saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [queues, saving]);

  async function run(task: () => Promise<unknown>, message: string) {
    if (writing.current) return false;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      await task();
      setNotice(message);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed. Check inventory before retrying.");
      return false;
    } finally {
      await refresh();
      writing.current = false;
      setSaving(false);
    }
  }

  function change(next: typeof tab) {
    if (saving || next === tab) return;
    setTab(next);
    setSearch("");
    window.scrollTo(0, 0);
  }

  function queue(mode: Mode, lines: Line[]) {
    setQueues(prev => ({ ...prev, [mode]: lines }));
  }

  function confirmBatch(mode: Mode, lines: Line[]) {
    const count = lines.reduce((n, l) => n + l.quantity, 0);
    return run(() => commitBatch(lines, mode, pending => queue(mode, pending)),
      count + (count === 1 ? " pair" : " pairs") + (mode === "in" ? " added to inventory" : " sold · Stock updated"));
  }

  return (
    <>
      <header className="top">
        <div className="wrap top-inner">
          <button className="wordmark" onClick={() => change("inventory")}>
            <svg width="42" height="40" viewBox="0 0 44 40" fill="currentColor" aria-hidden="true">
              <path d="M5 26 10 9q1-3 4-1l7 7 5-2 2 3-4 3 2 2 5-3 3 3-4 3 8 1q5 1 5 6H14q-7 0-9-5Z"/>
              <path d="M3 30q3 5 12 5h27l-2 3H13q-7 0-11-4zM1 17h5l-1 3H0zm1-6h6l-1 3H1z"/>
            </svg>
            Shoe Mart
          </button>
          <nav aria-label="Shop sections">
            {tabs.map(([id, name, Icon]) => (
              <button key={id} aria-current={tab === id ? "page" : undefined} disabled={saving} onClick={() => change(id)}>
                <Icon size={18}/>{name}
                {(id === "in" || id === "out") && queues[id].length > 0 && <b>{queues[id].length}</b>}
              </button>
            ))}
          </nav>
          <div className="actions">
            <button className="icon" aria-label="Refresh inventory" disabled={loading || saving}
              onClick={() => { setLoading(true); void refresh(); }}>
              <RefreshCw size={17} className={loading ? "animate-spin" : ""}/>
            </button>
            <button disabled={offline || loading || saving} className="btn report" onClick={() => setReport(true)}>
              <MessageCircle size={18}/><span>WhatsApp <i>report</i></span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {offline && <p className="problem">Cloud data unavailable. Check your connection. <button onClick={refresh}>Retry</button></p>}
        <div key={tab} className="enter">
          {tab === "inventory" && <LedgerView products={products} sales={sales} loading={loading || offline}
            onEdit={setEditing} onChange={change} />}
          {tab === "loose" && <LooseEntry products={products} busy={loading || saving || offline}
            save={async lines => {
              const ok = await run(() => commitBatch(lines,"in",()=>{}), "Product saved · " + lines[0].product.model);
              if (ok) { setTab("inventory"); window.scrollTo(0,0); }
              return ok;
            }}/>}
          {(tab === "in" || tab === "out") && <Counter mode={tab} products={products}
            lines={queues[tab]} setLines={lines => queue(tab, lines)}
            blocked={saving || loading || offline || report} saving={saving}
            confirm={lines => confirmBatch(tab, lines)} onSales={() => change("sales")} />}
          {tab === "sales" && <>
            <div className="section-heading"><h1>Bills & Reports</h1>
              <input type="search" placeholder="Search sales by article or size" aria-label="Search sales"
                className="field" value={search} onChange={e => setSearch(e.target.value)}/>
            </div>
            <SalesHistoryView onReport={()=>setReport(true)} sales={sales} search={search}
              onUpdateSale={async (sale, qty, price) => { await run(() => reviseSale(products, sale, qty, price), "Sale updated"); }}
              onDeleteSale={async sale => {
                if (window.confirm("Undo sale of " + sale.article + " and restore " + sale.quantity + " pair(s)?"))
                  await run(() => reviseSale(products, sale, 0, sale.price), "Sale removed · Stock restored");
              }} />
          </>}
        </div>
      </main>
      {editing && <ProductEditor initial={editing} busy={saving} close={() => setEditing(undefined)}
        onSave={async (p, photo) => {
          if (products.some(other => other.id !== p.id && identity(p) === identity(other)))
            throw Error("This item and colour already exist. Use Scan In or Loose + to add pairs.");
          if (await run(() => saveProduct(p, photo), "Article updated")) setEditing(undefined);
          else throw Error("Save failed. Check your connection or reopen this article.");
        }}
        onDelete={async () => {
          if (sales.some(sale => sale.productId === editing.id)) { window.alert("Keep articles with sales history. Set available quantities to zero instead."); return; }
          if (window.confirm("Delete article " + editing.article + " and its stock?") &&
            await run(() => removeProduct(editing), "Article deleted")) setEditing(undefined);
        }}/>}
      <WhatsAppReportSheet open={report} onClose={() => setReport(false)} products={products} sales={sales}/>
      <ShopAssistant products={products} sales={sales} ready={!loading && !offline} hidden={!!editing || report || saving || tab==="in" || tab==="out" || tab==="loose"} onReport={() => setReport(true)}/>
      {(notice || error) && <div role="status" className={"toast " + (error ? "failed" : "")}>
        {error || notice}<button aria-label="Dismiss" onClick={() => { setNotice(""); setError(""); }}><X size={17}/></button>
      </div>}
    </>
  );
}
