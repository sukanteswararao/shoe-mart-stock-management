/* Run with node --test tests/stock.test.mjs. No network or shop credentials used. */
import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const modules = {};
function load(file) {
  if (modules[file]) return modules[file];
  const source = fs.readFileSync(path.join(__dirname, "../lib", file + ".ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  modules[file] = exports;
  new Function("exports", "require", js)(exports, dep => load(dep.replace(/^\.\//,"")));
  return exports;
}
const { preview, matchScan, newProduct } = load("stock");
const { getProductAvailable, mapDbProduct, buildSizesStockPayload, findMatchingProduct } = load("inventory");
const { parseLabelText, parseBarcodePayload } = load("labelParser");
const product = newProduct({article: "01", company: "Paragon"});
const line = (product, size, code, quantity = 1) => ({ product, size, code, quantity });

test("Paragon 01 stays grouped after ten intervening articles", () => {
  const lines = [line(product,"7","12345678")];
  for (let i = 0; i < 10; i++)
    lines.push(line(newProduct({article: "A" + i, company: "Bata"}),"6","B" + i));
  lines.push(line(newProduct({article: "Art. 01", company:"paragon"}),"8","22345678"));
  lines.push(line(product,"7","12345678"));
  const catalog = preview([], lines, "in");
  assert.equal(catalog.length, 11);
  const p = catalog[0];
  assert.equal(p.stock["7"], 2);
  assert.equal(p.stock["8"], 1);
  const reloaded = mapDbProduct({id: "a", sizes_stock: buildSizesStockPayload(p), article_number: "01", company_name:"Paragon"});
  const scan = matchScan([reloaded], parseBarcodePayload("22345678"));
  assert.equal(scan.size,"8");
  const [sold] = preview([reloaded], [line(reloaded,scan.size,scan.code)], "out");
  assert.equal(getProductAvailable(sold),2);
  assert.equal(sold.sold["7"],0);
  assert.equal(sold.sold["8"],1);
  assert.throws(() => preview([sold], [line(sold,"8",scan.code)], "out"));
  assert.throws(() => preview([sold], [line(sold,"7","",1),line(sold,"7","",2)], "out"));
  assert.equal(getProductAvailable(sold),2);
});
test("Different brands, leading zeros and ambiguous barcodes", () => {
  const bata = newProduct({article:"01",company:"Bata"});
  const catalog = preview([], [line(product,"6","12121212"),line(product,"8","12121212"),line(bata,"9","")], "in");
  assert.equal(catalog.length,2);
  assert.equal(findMatchingProduct(catalog, {article:"01"}),undefined);
  assert.equal(findMatchingProduct(catalog, {article:"1"}),undefined);
  assert.equal(matchScan(catalog,parseBarcodePayload("12121212")).size,"");
  assert.throws(() => preview(catalog,[line(bata,"6","12121212")],"in"));
});
test("Box sticker and structured barcode", () => {
  const label = parseLabelText("PARAGON\nArticle No: 01\nSIZE: 7\nMRP ₹499");
  assert.equal(label.article,"01");
  assert.equal(label.company,"Paragon");
  assert.equal(label.size,"7");
  assert.equal(label.mrp,499);
  assert.equal(parseBarcodePayload("PAR-01|9|599").size,"9");
  assert.equal(parseBarcodePayload("8901234567890").article,undefined);
});
test("Reject invalid sizes, fractions and negative movements", () => {
  for (const [size,qty] of [["0",1],["8",0],["7",-1],["9",0.5]])
    assert.throws(() => preview([], [line(product,size,"",qty)],"in"));
});

const { totals, buildWhatsAppReportText, dayKey } = load("whatsapp");
const { mapDbSale } = load("inventory");

test("Separate MRP, actual selling price, cost and dated shop expenses", () => {
  const product = newProduct(parseBarcodePayload("01|7|599|Black|Paragon"));
  const [p] = preview([], [{ ...line(product,"7","C",2), price:495 }],"in");
  assert.equal(p.mrp,599);
  assert.equal(p.sellingPrice,495);
  assert.equal(p.colour,"Black");
  const options = { timeframe:"On-Demand", customStartDate:"2026-12-01", customEndDate:"2026-12-05",
    includeSold:true, expenses:[{date:"2026-12-05",name:"Travel",amount:45.25},{date:"2026-12-06",name:"Rent",amount:3000}] };
  const sale = { price:490, quantity:2, unitCost:300, article:"01", productName:"Paragon", size:"7", createdAt:"2026-12-01T08:30:00" };
  const report = buildWhatsAppReportText([p],[sale],options);
  assert.match(report,/Net profit .*334.75/);
  assert.doesNotMatch(report,/Rent/);
  assert.equal(totals([sale],[{amount:450}]).net,-70);
  assert.equal(totals([{...sale,unitCost:0}],[]).net,null);
  assert.equal(dayKey(new Date(2026,11,5)),"2026-12-05");
});

test("A later purchase price change does not change recorded sale costs",()=>{
  const catalog = new Map([["x",{purchasePrice:300,costs:[{from:"2026-10-01",value:225},{from:"2026-11-01",value:300}]}]]);
  const earlier = mapDbSale({id:1,product_id:"x",created_at:"2026-10-20"},catalog);
  assert.equal(earlier.unitCost,225);
  assert.equal(earlier.estimatedCost,false);
  assert.equal(mapDbSale({id:2,product_id:"x",created_at:"2026-09-01"},catalog).estimatedCost,true);
});

test("Box colours and MRPs survive a second size and a database round trip", () => {
  const [a] = preview([], [line({...product,colour:"Black",mrp:499},"7","10000111"),
    line({...product,colour:"Tan",mrp:599},"9","10000112")], "in");
  const p = mapDbProduct({id:"p1",article_number:"01",sizes_stock:buildSizesStockPayload(a)});
  const scan = matchScan([p],parseBarcodePayload("10000112"));
  assert.equal(scan.product.colour,"Tan");
  assert.equal(scan.product.mrp,599);
  assert.equal(scan.size,"9");
  assert.equal(getProductAvailable(p),2);
  assert.equal(parseLabelText("PARAGON\nArticle No. 01\nSize: UK 08\nBLACK\nMRP Rs. 599").size,"8");
});

// Exercise the real PostgREST request builder against an in-memory shop only.
test("Batch receiving, sales, revision checks and recovery after a rejected sale", async () => {
  const db = { products: [], sales: [] };
  let rejectNext = false;
  const supabase = createClient("https://mock.invalid","test", {
    auth: { persistSession:false, autoRefreshToken:false },
    global: { fetch: async (url, opts) => {
      const {pathname,searchParams:q} = new URL(url);
      const table = pathname.split("/").at(-1);
      const rows = db[table];
      const method = opts.method;
      if (rejectNext && table === "sales" && method === "POST") {
        rejectNext = false;
        return Response.json({message:"Rejected sale"},{status:400});
      }
      const body = opts.body && JSON.parse(opts.body);
      let result = rows;
      if (method === "POST") {
        const row = {...body,id:"row" + rows.length};
        rows.push(row);
        result = [row];
      }
      if (method === "PATCH" || method === "DELETE") {
        const row = rows.find(r => "eq." + r.id === q.get("id"));
        if (!row) throw Error("No row");
        if (table === "products") {
          const rev = row.sizes_stock.meta.revision;
          if (q.get("sizes_stock->meta->>revision") !== (rev ? "eq."+rev : "is.null"))
            return Response.json([]);
        }
        if (method === "PATCH") Object.assign(row,body);
        else rows.splice(rows.indexOf(row),1);
        result = [row];
      }
      return Response.json(opts.headers.get("Accept")?.includes("object") ? result[0] : result);
    } }
  });
  modules.supabase = {supabase};
  const { commitBatch, readStore, reviseSale, saveProduct } = load("store");
  const input = {...product, sellingPrice:500, purchasePrice:330};
  const pending = [];
  await commitBatch([line(input,"7","X",2), line(input,"8","Y",3)], "in", list => pending.push(list.length));
  assert.deepEqual(pending,[0]);
  const { products:[p] } = await readStore();
  assert.equal(db.products.length,1);
  assert.equal(getProductAvailable(p),5);
  await commitBatch([{...line(p,"8","Y"),price:450},line(p,"7","X")], "out", list => pending.push(list.length));
  assert.deepEqual(pending,[0,1,0]);
  const { products:[sold],sales } = await readStore();
  assert.equal(sales[0].price,450);
  assert.equal(sold.sellingPrice,500);
  assert.equal(getProductAvailable(sold),3);
  await assert.rejects(saveProduct(p), /Inventory changed/);
  await reviseSale([sold],sales[0],0,450);
  assert.equal(getProductAvailable((await readStore()).products[0]),4);
  rejectNext = true;
  await assert.rejects(commitBatch([line(p,"7","X")],"out",()=>assert.fail()), /Rejected sale/);
  assert.equal(getProductAvailable((await readStore()).products[0]),4);
  assert.equal(db.sales.length,1);
});
