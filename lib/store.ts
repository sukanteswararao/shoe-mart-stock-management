import { supabase } from "./supabase";
import { PaymentMode, Product, Sale } from "./types";
import {
  buildSizesStockPayload, getProductDisplayName, mapDbProduct, mapDbSale,
} from "./inventory";
import { applyLine, identity, Line, Mode, preview, validateProduct } from "./stock";

async function rows(table: "products" | "sales") {
  const result = [];
  for (let offset = 0; ; ) {
    const { data, error, count } = await supabase.from(table)
      .select("*", { count: "exact" }).order("created_at", { ascending: false })
      .order("id").range(offset, offset + 499);
    if (error) throw Error(error.message);
    result.push(...data);
    offset += data.length;
    if (!data.length || offset >= (count ?? offset)) return result;
  }
}

export async function readStore() {
  const [inventory, history] = await Promise.all([rows("products"), rows("sales")]);
  const products = inventory.map(mapDbProduct);
  const lookup = new Map(products.map(p => [p.id, p]));
  return { products, sales: history.map(s => mapDbSale(s, lookup)) };
}

async function photoUrl(photo: Blob) {
  const bucket = supabase.storage.from("slippers-photos");
  const extension = photo.type.split("/")[1] || "jpg";
  const path = "products/" + crypto.randomUUID() + "." + extension;
  const { error } = await bucket.upload(path, photo, { contentType: photo.type });
  if (error) throw Error("Photo upload failed. " + error.message);
  return bucket.getPublicUrl(path).data.publicUrl;
}

const conflict = "Inventory changed. Refresh and check the quantities before retrying.";

// Compare revisions so two tills cannot silently overwrite the same size counts.
// Rows from the previous app have no revision until their first write.
export async function saveProduct(product: Product, photo?: Blob): Promise<Product> {
  validateProduct(product);
  const costs = [...(product.costs || [])];
  if (costs.at(-1)?.value !== product.purchasePrice)
    costs.push({ from: new Date().toISOString(), value: product.purchasePrice });
  const payload = {
    company_name: product.company.trim(), brand_name: product.brand.trim(),
    model_number: product.model.trim(), article_number: product.article.trim(),
    category: product.category, colour: product.colour.trim(),
    purchase_price: product.purchasePrice, selling_price: product.sellingPrice,
    photo_url: photo ? await photoUrl(photo) : product.photoUrl || "",
    sizes_stock: buildSizesStockPayload({ ...product, costs, revision: crypto.randomUUID() }),
  };
  const table = supabase.from("products");
  const key = "sizes_stock->meta->>revision";
  const update = table.update(payload).eq("id", product.id);
  const request = !product.id ? supabase.from("products").insert(payload)
    : product.revision ? update.eq(key, product.revision) : update.is(key, null);
  const { data, error } = await request.select("*").maybeSingle();
  if (error) throw Error(error.message);
  if (!data) throw Error(conflict);
  return mapDbProduct(data);
}

export async function removeProduct(p: Product) {
  const request = supabase.from("products").delete().eq("id", p.id);
  const key = "sizes_stock->meta->>revision";
  const { data, error } = await (p.revision ? request.eq(key, p.revision) : request.is(key, null))
    .select("id").maybeSingle();
  if (error || !data) throw Error(error?.message || conflict);
}

// Existing installations expose products and sales as separate REST resources.
// Restore stock on a rejected sale, but never overwrite a newer change or
// assume an ambiguous network response means the sale was rejected.
async function writeSale(old: Product, next: Product, quantity: number, size: string,
  price: number, previous?: Sale, paymentMode?: PaymentMode, orderId?: string) {
  const saved = await saveProduct(next);
  const values = { quantity, selling_price: price, total_amount: quantity * price };
  const table = supabase.from("sales");
  const sale = { ...values, product_id: old.id, product_name: getProductDisplayName(old), article_number: old.article, size };
  let record = { ...sale, ...(paymentMode ? { payment_mode: paymentMode } : {}), ...(orderId ? {order_id:orderId} : {}) } as typeof sale & {payment_mode?: PaymentMode;order_id?:string};
  const request = previous
    ? (quantity ? table.update(values) : table.delete()).eq("id", previous.id)
        .eq("quantity", previous.quantity).eq("selling_price", previous.price)
    : table.insert(record);
  let result = await request.select("id").maybeSingle();
  // Older installations may lack order_id and/or payment_mode. Only retry explicit
  // missing-column errors (the first insertion was rejected, not a transport error).
  if (!previous) for(let i=0;i<2 && result.error?.code==="PGRST204";i++) {
    if(record.order_id && result.error.message.includes("order_id")) {
      const {order_id: omitted,...rest}=record; void omitted; record=rest;
    } else if(record.payment_mode && result.error.message.includes("payment_mode")) {
      const {payment_mode: mode,...rest}=record;
      record={...rest,product_name:sale.product_name+" · [SM:"+mode+"]"};
    } else break;
    result=await table.insert(record).select("id").maybeSingle();
  }
  const { data, error, status } = result;
  if (!status || status >= 500)
    throw Error("Sale status uncertain. Check Sales and stock before retrying.");
  if (error || !data) {
    try {
      await saveProduct({ ...old, revision: saved.revision });
    } catch {
      throw Error("Could not restore stock. Check Sales and article " + old.article + " manually.");
    }
    throw Error(error?.message || conflict);
  }
  return saved;
}

export async function reviseSale(products: Product[], sale: Sale, quantity: number, price: number) {
  const p = products.find(p => p.id === sale.productId);
  if (!p) throw Error("The original article is missing. Check this sale manually.");
  const sold = (p.sold[sale.size] || 0) + quantity - sale.quantity;
  if (sold < 0 || sold > (p.stock[sale.size] || 0) || !Number.isSafeInteger(quantity) ||
      quantity < 0 || !Number.isFinite(price) || price < 0)
    throw Error("Check the available stock and price for size " + sale.size + ".");
  await writeSale(p, { ...p, sold: { ...p.sold, [sale.size]: sold } }, quantity, sale.size, price, sale);
}

export async function commitBatch(lines: Line[], mode: Mode, progress: (remaining: Line[]) => void) {
  let { products } = await readStore();
  preview(products, lines, mode);
  if (mode === "out" && lines.some(l => products.find(p => p.id === l.product.id)?.sellingPrice !== l.product.sellingPrice))
    throw Error("Selling price changed. Remove this pair and scan it again.");
  if (lines.some(l => (l.price ?? l.product.sellingPrice) <= 0))
    throw Error("Set a selling price for each article before confirming.");
  const orderId = mode === "out" ? crypto.randomUUID() : undefined;
  let pending = [...lines];
  while (pending.length) {
    const first = pending[0];
    const { old, next } = applyLine(products, first, mode);
    let saved: Product;
    let group = [first];
    if (mode === "in") {
      group = pending.filter(l => identity(l.product) === identity(first.product));
      const combined = preview(products, group, mode)[0];
      saved = await saveProduct(combined, group.findLast(l => l.photo)?.photo);
    } else {
      if (!old || next.sellingPrice !== first.product.sellingPrice)
        throw Error("Selling price changed. Remove this pair and scan it again.");
      saved = await writeSale(old, next, first.quantity, first.size, first.price ?? next.sellingPrice, undefined, first.paymentMode, orderId);
    }
    products = [saved, ...products.filter(p => p !== old)];
    pending = pending.filter(l => !group.includes(l));
    progress(pending);
  }
}
