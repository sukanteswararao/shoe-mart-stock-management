import { getProductAvailable, getProductDisplayName, getAvailableForSize, getActiveSizes } from "./inventory";
import type { Product, Sale } from "./types";

export const IST = "Asia/Kolkata";
const dayFormat = new Intl.DateTimeFormat("en-CA", {timeZone: IST, year:"numeric", month:"2-digit", day:"2-digit"});
export const istDay = (d = new Date()) => dayFormat.format(d);
export const money = (n: number) => "₹" + n.toLocaleString("en-IN", {maximumFractionDigits:2});
export function shiftDay(day: string, amount: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0,10);
}
export function cutoff(day: string) { return new Date(day + "T22:00:00+05:30"); }
export function reportDay(now = new Date()) {
  const day = istDay(now);
  return now >= cutoff(day) ? day : shiftDay(day,-1);
}
export function salesRange(day: string) {
  return {start: cutoff(shiftDay(day,-1)).toISOString(), end: cutoff(day).toISOString()};
}
export function salesInRange(sales: Sale[], start: string, end: string) {
  return sales.filter(s => Date.parse(s.createdAt) >= Date.parse(start) && Date.parse(s.createdAt) < Date.parse(end));
}
export function label(p: Product) {
  return [getProductDisplayName(p), p.article && p.article !== p.model ? "#" + p.article : "", p.colour].filter(Boolean).join(" · ");
}
export type LowStock = {product: Product; scope: string; count: number};
export function lowStock(products: Product[]): LowStock[] {
  return products.flatMap(product => {
    const sizes = getActiveSizes(product).map(scope => ({product,scope,count:getAvailableForSize(product,scope)}));
    return [{product,scope:"model",count:getProductAvailable(product)}, ...sizes].filter(x => x.count >= 1 && x.count <= 3);
  }).sort((a,b) => a.count-b.count || label(a.product).localeCompare(label(b.product)));
}
export function saleSummary(sales: Sale[], products: Product[]) {
  const grouped = new Map<string,{name:string;size:string;quantity:number;revenue:number}>();
  let cents = 0, pairs = 0;
  const orders = new Set<string>();
  const catalog = new Map(products.map(p => [p.id,p]));
  for (const s of sales) {
    const p = s.productId ? catalog.get(s.productId) : undefined;
    const name = p ? label(p) : [s.productName,s.article && "#" + s.article,s.colour].filter(Boolean).join(" · ");
    const key = JSON.stringify([s.productId || name,s.size]);
    const row = grouped.get(key) || {name,size:s.size,quantity:0,revenue:0};
    row.quantity += s.quantity;
    const price = Math.round(s.price * 100) * s.quantity;
    row.revenue += price;
    cents += price; pairs += s.quantity;
    orders.add(s.orderId ? "order:" + s.orderId : "legacy:" + s.id);
    grouped.set(key,row);
  }
  return {revenue:cents/100,pairs,orders:orders.size,legacy:sales.some(s=>!s.orderId),
    items:[...grouped.values()].sort((a,b)=>b.quantity-a.quantity || a.name.localeCompare(b.name)).map(x=>({...x,revenue:x.revenue/100}))};
}
export function cleanParameter(value: string) {
  return value.replace(/\s+/g," ").trim() || "Not specified";
}
export function splitDetails(lines: string[], limit=480) {
  const pages: string[] = [];
  let page = "";
  for (const item of lines) {
    const line = cleanParameter(item);
    // Preserve the entire list, even unusually long model names.
    for (let pos=0;pos<line.length;pos+=limit) {
      const part = line.slice(pos,pos+limit);
      if (page && page.length+3+part.length>limit) {pages.push(page); page="";}
      page += (page ? " | " : "") + part;
    }
  }
  if (page) pages.push(page);
  return pages;
}
export type TemplateJob = {job_key:string;kind:"daily"|"daily_items";params:string[]};
export function nightlyJobs(day:string, sales:Sale[], products:Product[]):TemplateJob[] {
  const range = salesRange(day);
  const summary = saleSummary(salesInRange(sales,range.start,range.end),products);
  const period = shiftDay(day,-1) + " 10 PM – " + day + " 10 PM IST";
  const pages = splitDetails(summary.items.map(x => x.name + " / size " + x.size + " × " + x.quantity + " (" + money(x.revenue) + ")"));
  return [{job_key:"daily:"+day,kind:"daily",params:[period,money(summary.revenue),String(summary.orders)+(summary.legacy?" (includes ungrouped legacy records)":""),String(summary.pairs),String(pages.length)]},
    ...pages.map((page,i):TemplateJob=>({job_key:"daily:"+day+":items:"+String(i+1),kind:"daily_items",params:[day,(i+1)+"/"+pages.length,page]}))];
}
export function reportPreview(sales: Sale[], products: Product[], title:string) {
  const s = saleSummary(sales,products);
  return ["*SHOE MART — "+title+"*", "Revenue: "+money(s.revenue),"Orders: "+s.orders+(s.legacy?" (legacy sale rows counted individually)":""),"Pairs: "+s.pairs,
    ...s.items.map(x=>"• "+x.name+" | Size "+x.size+" × "+x.quantity+" | "+money(x.revenue))].join("\n");
}
