"use client";

import { useState } from "react";
import {
  ArrowUpRight, Boxes, CalendarDays, ChevronRight, Download, Layers,
  PackageOpen, ScanBarcode, Search, ShoppingBag, TriangleAlert,
} from "lucide-react";
import {
  formatINR, getActiveSizes, getAvailableForSize, getProductAvailable,
  getProductDisplayName, getProductStatus, isSameLocalDay,
} from "@/lib/inventory";
import { searchProduct, Mode } from "@/lib/stock";
import { exportInventoryCSV } from "@/lib/whatsapp";
import { LedgerFilter, Product, Sale } from "@/lib/types";
import { Sneaker, Thumbnail } from "./Sneaker";

const filters: LedgerFilter[] = ["All", "Box", "Loose", "Company", "Normal", "Low Stock"];

export function LedgerView({ products, sales, loading, onEdit, onChange }: {
  products: Product[];
  sales: Sale[];
  loading: boolean;
  onEdit: (product: Product) => void;
  onChange: (next: Mode | "sales") => void;
}) {
  const [filter, setFilter] = useState<LedgerFilter>("All");
  const [search, setSearch] = useState("");
  const filtered = products.filter(p => searchProduct(p, search) &&
    (filter === "All" || filter === p.itemType || filter === p.qualityTier ||
      (filter === "Low Stock" && getProductStatus(p) !== "In Stock")));
  const metrics = [
    ["Pairs in stock", products.reduce((n,p) => n + getProductAvailable(p), 0), Boxes],
    ["Articles", products.length, Layers],
    ["Sold today", sales.reduce((n,s) => n + (isSameLocalDay(s.createdAt) ? s.quantity : 0), 0), ShoppingBag],
    ["Low stock", products.filter(p => getProductStatus(p) !== "In Stock").length, TriangleAlert],
  ] as const;
  return <>
    <section className="banner">
      <Sneaker/>
      <div className="banner-copy">
        <div className="today"><CalendarDays size={15}/><span suppressHydrationWarning>
          {!loading && new Date().toLocaleDateString("en-IN", { weekday: "long", day:"numeric", month:"long", year:"numeric" })}
        </span></div>
        <h1>Stock overview</h1>
        <div className="actions">
          <button className="btn primary" onClick={() => onChange("in")}><ScanBarcode size={21}/>Stock In</button>
          <button className="btn" onClick={() => onChange("out")}><ArrowUpRight size={20}/>Stock Out</button>
        </div>
      </div>
    </section>
    <div className="stats">
      {metrics.map(([label, value, Icon], i) =>
        <button key={label} className="metric" onClick={() => {
          if (i === 2) return onChange("sales");
          setSearch("");
          setFilter(i === 3 ? "Low Stock" : "All");
          document.getElementById("articles")?.scrollIntoView({ block: "start" });
        }}>
          <span className="badge-icon"><Icon size={23}/></span>
          <span>{label}<strong key={value}>{loading && !products.length ? "—" : value}</strong></span>
        </button>)}
    </div>
    <section className="panel catalogue" id="articles">
      <div className="toolbar">
        <h2>Inventory <small>{filtered.length}</small></h2>
        <label className="find"><Search size={17}/>
          <input type="search" aria-label="Search inventory" placeholder="Search article, brand or barcode"
            value={search} onChange={e => setSearch(e.target.value)}/>
        </label>
        <button className="btn export" disabled={!filtered.length} onClick={() => exportInventoryCSV(filtered)}>
          <Download size={16}/>Export CSV
        </button>
      </div>
      <div className="filters">{filters.map(f =>
        <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "All" ? "All items" : f}</button>)}
      </div>
      <div className="product columns">
        <span>Product</span><span>Size × Pairs</span><span>Available</span><span>Selling price</span><span>Status</span>
      </div>
      {filtered.map(p => {
        const status = getProductStatus(p);
        const sizes = getActiveSizes(p);
        return <button key={p.id} className="product entry" onClick={() => onEdit(p)}>
          <span className="item">
            <Thumbnail url={p.photoUrl} category={p.category}/>
            <span>
              <strong>{p.nickname || getProductDisplayName(p)}</strong>
              <span className="subline">#{p.article} · {p.category}{p.colour && " · " + p.colour}</span>
            </span>
          </span>
          <span className="sizes">{sizes.map(size =>
            <span key={size} className={getAvailableForSize(p,size) ? "" : "zero"}>
              {size}<i>×</i>{getAvailableForSize(p,size)}
            </span>)}{!sizes.length && "—"}</span>
          <span className="qty">{getProductAvailable(p)} <i>pairs</i></span>
          <span className="price">{formatINR(p.sellingPrice)}{p.mrp > 0 && <small>MRP {formatINR(p.mrp)}</small>}</span>
          <span className="status" data-status={status}>{status}</span>
          <ChevronRight className="more" size={17}/>
        </button>;
      })}
      {!filtered.length && <div className="empty">
        <PackageOpen size={34}/>
        <h3>{loading ? "Waiting for inventory" : products.length ? "No matching articles" : "Add your first article"}</h3>
        {!loading && <button className="btn" onClick={() => {
          if (products.length) { setFilter("All"); setSearch(""); } else onChange("in");
        }}>{products.length ? "Clear filters" : "Scan a box"}</button>}
      </div>}
    </section>
  </>;
}
