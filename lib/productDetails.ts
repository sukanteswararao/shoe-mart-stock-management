import { isSize, normalizeSize, getAvailableForSize } from "./inventory";
import type { Product } from "./types";
const collator = new Intl.Collator("en", { numeric: true });
export const suggestedSizes = [...Array.from({length:14},(_,i)=>String(i+1)), ...Array.from({length:9},(_,i)=>"K"+(i+5))];
export function sortedSizes(values: string[]) {
  return [...new Set(values.map(normalizeSize).filter(isSize))].sort(collator.compare);
}
export function sizeCounts(product: Product, incoming = false, detected = "") {
  const active = [...Object.keys(product.stock), ...Object.keys(product.sold)].filter(s => getAvailableForSize(product,s)>0 || (!product.sizeOptions && (product.sold[s] || 0)>0));
  const sizes = sortedSizes([...(product.sizeOptions ?? suggestedSizes), ...active, detected]);
  return Object.fromEntries(sizes.map(s => [s, incoming ? Number(s === normalizeSize(detected)) : getAvailableForSize(product,s)]));
}
export function priceTotals(product: Pick<Product,"mrp"|"sellingPrice"|"purchasePrice"|"gstRate">, counts: Record<string,number>) {
  const pairs = Object.values(counts).reduce((n,q)=>n+q,0);
  const rate = product.gstRate ?? 0;
  const gst = (price:number) => price * rate / (100+rate);
  return { pairs, purchase: pairs*product.purchasePrice, retail: pairs*product.sellingPrice, mrp: pairs*product.mrp,
    profitPerPair: product.sellingPrice-product.purchasePrice,
    profit: pairs*(product.sellingPrice-product.purchasePrice), purchaseGst: pairs*gst(product.purchasePrice),
    retailGst: pairs*gst(product.sellingPrice), retailExGst: pairs*(product.sellingPrice-gst(product.sellingPrice)) };
}
export function checkCounts(counts:Record<string,number>) {
  if (Object.entries(counts).some(([s,q])=>!isSize(s)||!Number.isSafeInteger(q)||q<0)) throw Error("Enter whole, non-negative quantities.");
}
