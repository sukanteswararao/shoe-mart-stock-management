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
const { parseLabelText, parseBarcodePayload, combineReadings } = load("labelParser");
const product = newProduct({article: "01", company: "Paragon"});
const line = (product, size, code, quantity = 1) => ({ product, size, code, quantity });

test("Unknown and local brands never default to Redwood from an article code",()=>{
  const {identifyLayout}=load("labelVision");
  const raw="ART NO: R-001\nSIZE 7\nCOL: TAN\nMRP: \u20b9199/-";
  assert.equal(parseLabelText(raw).company,undefined);
  assert.equal(identifyLayout(raw,parseLabelText(raw)),"");
  assert.equal(parseLabelText("BRAND: City Walk\n"+raw).company,"City Walk");
  assert.equal(parseLabelText("REDWOOD\n"+raw).company,"Redwood");
  const {normalizeVisionResponse}=load("visionLabel");
  const [unknown,actual,newBrand]=normalizeVisionResponse({labels:[
    {company:"Redwood",brandText:null,article:"R-001",rawText:raw},
    {company:"Redwood",brandText:"REDWOOD",article:"R-001",rawText:"REDWOOD\n"+raw},
    {company:"City Walk",brandText:"CITY WALK",article:"R-001",rawText:"CITY WALK\n"+raw},
  ]});
  assert.equal(unknown.company,undefined);assert.equal(actual.company,"Redwood");assert.equal(newBrand.company,"City Walk");
});
test("Independent MRP confirmation rejects incorrect digits and preserves genuine 1199",()=>{
  const {confirmVisionPrice,reconcileScannedPrice}=load("mrp");
  assert.equal(confirmVisionPrice(199,199,"\u20b9199","199/-"),199);
  assert.equal(confirmVisionPrice(1199,1199,"\u20b91,199","\u20b91199.00"),1199);
  assert.equal(confirmVisionPrice(1199,199,"1199","\u20b9199"),199);
  assert.equal(confirmVisionPrice(1199,199,"\u20b91199","\u20b9199"),undefined);
  assert.equal(confirmVisionPrice(249,299,"\u20b9249","\u20b9299"),undefined);
  assert.equal(confirmVisionPrice(199,199,undefined,"\u20b9199"),undefined);
  assert.equal(reconcileScannedPrice(1199),undefined);
  assert.equal(reconcileScannedPrice(undefined,1199),undefined);
  assert.equal(reconcileScannedPrice(undefined,1199,true),1199);
});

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
test("Sticker without barcode separates article, size, printed MRP and packing date", () => {
  const p = parseLabelText("PARAGON\nArticle No. : 01\nColour : Blue\nSIZE : 5\nMRP : Rs. 229.00\nPacked 15/10/2026");
  assert.deepEqual([p.brand,p.article,p.colour,p.size,p.mrp,p.barcode], ["Paragon","01","Blue","5",229,undefined]);
  const catalog = preview([], [line(newProduct(p), p.size, "")], "in");
  const second = parseLabelText("PARAGON\nART. NO. : 01\nCOLOUR : BLACK\nSIZE : UK 08\nM.R.P. Rs. 599.00\n8901234567890");
  assert.deepEqual([second.article,second.size,second.mrp], ["01","8",599]);
  assert.equal(matchScan(catalog,second).product,undefined);
  const {product, size} = matchScan(catalog,{...second,colour:" blue "});
  assert.equal(product.mrp,599);
  const merged = preview(catalog,[line(product, size, "")], "in");
  assert.equal(merged.length,1);
  assert.equal(merged[0].stock["5"],1);
  assert.equal(merged[0].stock["8"],1);
});
test("Punctuation, separated digits, leading zeroes and distinct selling rates", () => {
  const p = parseLabelText("BRAND: City Walk\nART NO.\n0098-A\nSIZE (UK/IND) : 05\nCOST Rs 115\nM.R.P. (incl of taxes) : ₹ 1,299.50");
  assert.deepEqual([p.brand,p.article,p.size,p.purchasePrice,p.mrp],["City Walk","0098-A","5",undefined,1299.5]);
  assert.equal(parseLabelText("SIZE UK 5 M R P: Rs. 2 2 9 /-").mrp,229);
  assert.equal(parseLabelText("MRP\nRs. 229.00").mrp,229);
  assert.equal(parseLabelText("SIZE UK 02").size,"2");
  assert.equal(parseLabelText("BATA\n\nSIZE UK\n\n10").size,"10");
  assert.equal(parseLabelText("MRP229\nSIZE5").mrp,229);
  assert.equal(parseBarcodePayload("A-03|05|229").size,"5");
});
test("Never use wholesale, packing date, discount or barcode as retail price", () => {
  for (const raw of ["MRP: 15/10/2026","MRP: 15% OFF","MRP : 8901234567890","MRP: unreadable\nCOST Rs. 15","COST Rs 15","SALE Rs 15","8901234567890"]) {
    assert.equal(parseLabelText(raw).mrp,undefined,raw);
  }
  assert.equal(parseLabelText("PARAGON\nBARCODE 8901234567890").article,undefined);
});
test("Uncertain readings require review and majority agreement restores missed digits", () => {
  const bad = parseLabelText("MRP 15 SIZE 8");
  const good = parseLabelText("MRP 229 SIZE 5");
  assert.equal(combineReadings([bad, good]).mrp,undefined);
  assert.equal(combineReadings([bad, good]).size,undefined);
  assert.equal(combineReadings([bad, good, good]).mrp,229);
  assert.equal(combineReadings([bad, good, good]).size,"5");
});
test("Framing follows the camera preview at each zoom",()=>{
  const {captureArea}=load("stickerImage");
  for(const [width,height] of [[1920,1080],[1080,1920]]) {
    const base=captureArea(width,height,400,300);
    for(const zoom of [1,1.5,2]) {
      const r=captureArea(width,height,400,300,zoom);
      assert.equal(r.x*2+r.w,width);
      assert.equal(r.y*2+r.h,height);
      assert.ok(Math.abs(r.w*zoom-base.w)<.01);
      assert.ok(Math.abs(r.w/r.h-4/3)<.001);
    }
  }
});

test("Find separate printed labels and skip blank paper",()=>{
  const {stickerRegions}=load("stickerImage");
  const width=480,height=250,data=new Uint8ClampedArray(width*height*4);
  for(const left of [20,170,320]) for(let y=40;y<180;y++) for(let x=0;x<110;x++) {
    const i=(width*y+left+x)*4;
    const ink=left!==320 && y%16<9 && x%14<6;
    data.fill(ink?0:230,i,i+3);
  }
  const labels=stickerRegions({width,height,data});
  assert.equal(labels.length,2);
  assert.ok(labels[0].x+labels[0].w<labels[1].x);
});

test("A split digit in a printed price survives a white crease",()=>{
  const {digitMask,priceRow}=load("gridOcr");
  const w=400,h=600,data=new Uint8ClampedArray(w*h*4).fill(255);
  const rect=(x,y,a,b)=>{for(let k=y;k<y+b;k++) data.fill(0,(k*w+x)*4,(k*w+x+a)*4);};
  for(const y of [31,121,211,301]) rect(24,y,350,3);
  assert.ok(priceRow(data,w,h));
  for(const x of [240,273,306]) {
    rect(x,240,20,24);
    rect(x,269,20,22);
  }
  const digits=digitMask(data,w,h,[.56,.39,.93,.5],true);
  assert.equal(digits.count,3);
  assert.equal(digits.ink.reduce((s,n)=>s+n,0),51*20*3);
});

test("Handle split articles, adjacent prices, and certification codes",()=>{
  const item=parseLabelText("Indus\nSIZE ART: 3361 2 IS 6721 8 COL: CHR\n25.9 CM MRP: Rs 329.00");
  assert.deepEqual([item.article,item.size,item.mrp],["33612","8",329]);
  assert.equal(parseLabelText("SIZE:- MRP:-\n2 229/-").mrp,229);
  assert.equal(parseLabelText("SIZE 2 MRP Rs 2 299").mrp,2299);
  assert.equal(parseLabelText("ART: 3361 2\n\nIS 6721").article,"33612");
  assert.equal(parseLabelText("TYPE-02\nIS 6721").article,undefined);
});

test("Split footwear sticker columns preserve codes and exclude manufacturer details", () => {
  for (const [text,expected] of [
    ["SIZE LADIES ART:33612 FOOTWEAR\n8 COL: CHR TYPE-02\n25.9 CM MRP: ₹ 329 .00\nNet Qty 1Pair Date of Mfg 06/12/2024\nMarketed by INDUS FOOTPRINT LTD.\nManufactured by A-ONE FOOTWEARS", ["Indus","33612","CHR","8",329]],
    ["INDUS\nSIZE ART:6920\n7 COL: BR\n25.1 CM MRP ₹239.00\nMFG 05/11/2024",["Indus","6920","BR","7",239]],
    ["ART NO:- METRO-69\nCOLOUR:- TAN\nSIZE:- 2 MRP:- 229/-\nNUMBER OF COMMODITY:2N\nMANUFACTURED ON: 07/2024\nSAI INTERNATIONAL", [undefined,"METRO-69","Tan","2",229]],
    ["WG5060 BLACK\nSIZE 10 MRP ₹289.00\n27cm\nMANUFACTURED BY WALKAROO INTERNATIONAL PVT LTD",["Walkaroo","WG5060","Black","10",289]],
    ["WGR53248 TAN/CRM\nSIZE 06 MRP ₹299.00\nWALKAROO",["Walkaroo","WGR53248","Tan/CRM","6",299]],
    ["GOODLAND\nMRP ART COLOUR\n299/- LEMON PEACH\nSIZE CONTENT ONE PAIR FOOTWEAR\n8 GOODLAND",["Goodland","LEMON","Peach","8",299]],
    ["Gel-lite\nART : SALONI-6\nCOL : CHERRY SIZE 7\nMRP:349",["Gel-lite","SALONI-6","Cherry","7",349]],
  ]) {
    const p=parseLabelText(text);
    assert.deepEqual([p.company,p.article,p.colour,p.size,p.mrp],expected,text);
  }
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
  const [a,b] = preview([], [line({...product,colour:"Black",mrp:499},"7","10000111"),
    line({...product,colour:"Tan",mrp:599},"9","10000112")], "in");
  const p = mapDbProduct({id:"p1",article_number:"01",sizes_stock:buildSizesStockPayload(a)});
  const scan = matchScan([p],parseBarcodePayload("10000112"));
  assert.equal(scan.product.colour,"Tan");
  assert.equal(scan.product.mrp,599);
  assert.equal(scan.size,"9");
  assert.equal(getProductAvailable(p),1);
  assert.equal(getProductAvailable(b),1);
  assert.equal(b.colour,"Black");
  assert.equal(parseLabelText("PARAGON\nArticle No. 01\nSize: UK 08\nBLACK\nMRP Rs. 599").size,"8");
});

test("60 boxes merge across intervening scans by company, article and colour",()=>{
  const lines = Array.from({length:60},(_,i)=>line(newProduct({company:"Bata",article:String(i),colour:"White"}),"8",""));
  lines[0]=line({...product,colour:"BLUE"},"7","");
  lines[11]=line({...product,company:" paragon ",colour:"blue "},"8","");
  lines[33]=line({...product,colour:"Brown"},"7","");
  const inventory = preview([],lines,"in");
  assert.equal(inventory.length,59);
  assert.equal(inventory.reduce((n,p)=>n+getProductAvailable(p),0),60);
  const p=matchScan(inventory,parseLabelText("PARAGON\nART NO:01\nBLUE\nSIZE 8")).product;
  assert.equal(p.stock["7"],1);
  assert.equal(p.stock["8"],1);
});
test("Loose names, custom sizes, colour groups and sale guards survive reload",()=>{
  const loose = newProduct({itemType:"Loose",model:"Rain Soft",colour:"Red",mrp:200});
  const rows=preview([], [line(loose,"6.5","",2),line({...loose,model:"rain soft "},"XL",""),line({...loose,colour:"Blue"},"7","")],"in");
  assert.equal(rows.length,2);
  const p=mapDbProduct({id:"l",model_number:loose.model,colour:"Red",sizes_stock:buildSizesStockPayload(rows[1])});
  assert.equal(getProductAvailable(p),3);
  const sold=preview([p],[line(p,"6.5","")],"out")[0];
  assert.equal(sold.sold["6.5"],1);
  assert.equal(sold.sold.XL || 0,0);
  assert.throws(()=>preview([sold],[line(sold,"6.5","",2)],"out"));
  assert.equal(load("inventory").inventoryItem(sold).sizes.XL,1);
});
test("Factory lines cannot overwrite the sticker's local brand, colour and prices",()=>{
  const p=parseLabelText("CITY WALK\nModel No: A-019\nSize: 05\nMRP Rs 229\nColour: Teal\nManufactured by Bata\nBlack Road\nFactory Address 15");
  assert.deepEqual([p.company,p.article,p.size,p.mrp,p.colour],["City Walk","A-019","5",229,"Teal"]);
  assert.equal(p.model,undefined);
  assert.doesNotMatch(p.rawText,/Bata|Road|Factory/);
});
test("Legacy bills retain payment mode and report ranking uses pair counts",()=>{
  const p=mapDbSale({id:1,product_name:"Sky · [SM:Cash]",created_at:"2026-10-20",quantity:2,selling_price:99});
  assert.equal(p.productName,"Sky");
  assert.equal(p.paymentMode,"Cash");
  const report=buildWhatsAppReportText([], [p,{...p,productName:"Ocean",quantity:4}],{timeframe:"On-Demand",includeSold:true});
  assert.match(report,/TOP SELLERS[\s\S]*1\. Ocean[\s\S]*2\. Sky/);
  assert.match(load("whatsapp").reportLink("A + B","9000000000"),/wa.me\/919000000000\?text=A%20%2B%20B/);
});
// Exercise the real PostgREST request builder against an in-memory shop only.
test("Batch receiving, sales, revision checks and recovery after a rejected sale", async () => {
  const db = { products: [], sales: [] };
  let rejectNext = false;
  let legacy = false;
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
      if (legacy && table==="sales" && body?.payment_mode)
        return Response.json({code:"PGRST204",message:"Missing payment_mode column"},{status:400});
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
  await commitBatch([{...line(p,"8","Y"),price:450,paymentMode:"UPI"},line(p,"7","X")], "out", list => pending.push(list.length));
  assert.deepEqual(pending,[0,1,0]);
  const { products:[sold],sales } = await readStore();
  assert.equal(sales[0].price,450);
  assert.equal(sales[0].paymentMode,"UPI");
  assert.equal(sold.sellingPrice,500);
  assert.equal(getProductAvailable(sold),3);
  await assert.rejects(saveProduct(p), /Inventory changed/);
  await reviseSale([sold],sales[0],0,450);
  assert.equal(getProductAvailable((await readStore()).products[0]),4);
  rejectNext = true;
  await assert.rejects(commitBatch([line(p,"7","X")],"out",()=>assert.fail()), /Rejected sale/);
  assert.equal(getProductAvailable((await readStore()).products[0]),4);
  assert.equal(db.sales.length,1);
  legacy=true;
  const current=(await readStore()).products[0];
  await commitBatch([{...line(current,"8","Y"),paymentMode:"Cash"}],"out",()=>{});
  const after=(await readStore());
  assert.equal(after.sales.length,2);
  assert.equal(after.sales.at(-1).paymentMode,"Cash");
  assert.equal(getProductAvailable(after.products[0]),3);
  const bulk = Array.from({length:60},(_,i)=>line({...input,colour:i%2 ? "Brown" : "Blue"},i%3 ? "7" : "8",""));
  await commitBatch(bulk,"in",()=>{});
  const stored=(await readStore()).products.filter(p=>p.colour);
  assert.equal(stored.length,2);
  for (const row of stored) {
    assert.equal(row.stock["7"],20);
    assert.equal(row.stock["8"],10);
  }
});

test("IST 10 PM rollover and no skipped late-night transactions", () => {
  const {reportDay,salesRange,istDay,salesInRange}=load("automation");
  assert.equal(istDay(new Date("2026-12-28T19:00:00Z")),"2026-12-29");
  assert.equal(reportDay(new Date("2026-12-28T16:29:59Z")),"2026-12-27");
  assert.equal(reportDay(new Date("2026-12-28T16:30:00Z")),"2026-12-28");
  const range=salesRange("2026-12-28");
  assert.deepEqual(range,{start:"2026-12-27T16:30:00.000Z",end:"2026-12-28T16:30:00.000Z"});
  const sales=[{createdAt:"2026-12-27T22:15:00+05:30"},{createdAt:"2026-12-28T22:00:00+05:30"},{createdAt:"2026-12-27T21:59:59+05:30"}];
  assert.deepEqual(salesInRange(sales,range.start,range.end),[sales[0]]);
});
test("Automation works with exact per-size stock, model counts, and legacy bills", () => {
  const {lowStock,saleSummary,nightlyJobs}=load("automation");
  const p={...product,id:"p1",model:"Comfort",stock:{"7":5,"8":2},sold:{"7":3,"8":2}};
  const p2={...product,id:"p2",model:"Other",stock:{"7":10},sold:{"7":7}};
  assert.deepEqual(lowStock([p,p2]).map(x=>[x.product.id,x.scope,x.count]),[["p1","model",2],["p1","7",2],["p2","model",3],["p2","7",3]]);
  const base={productId:"p1",productName:"Comfort",article:"01",createdAt:"2026-12-28T10:00:00Z",price:199,quantity:1};
  const sales=[{...base,id:"1",orderId:"A",size:"7"},{...base,id:"2",orderId:"A",size:"8"},{...base,id:"3",size:"7",quantity:2}];
  const summary=saleSummary(sales,[p,p2]);
  assert.equal(summary.revenue,796);assert.equal(summary.orders,2);assert.equal(summary.pairs,4);assert.equal(summary.legacy,true);
  assert.equal(summary.items[0].quantity,3);
  const jobs=nightlyJobs("2026-12-28",sales,[p,p2]);
  assert.equal(jobs[0].job_key,"daily:2026-12-28");assert.equal(jobs[1].job_key,"daily:2026-12-28:items:1");
  assert.match(jobs[0].params[2],/legacy/);
  assert.equal(nightlyJobs("2026-12-28",[],[]).length,1);
});
test("Report details paginate instead of truncating items; template parameters have no newlines",()=>{
  const {splitDetails,cleanParameter}=load("automation");
  const lines=Array.from({length:100},(_,i)=>"Article "+i+" Size 7 × 2");
  const pages=splitDetails(lines,100);
  assert.ok(pages.length>1);
  assert.ok(pages.every(p=>p.length<=100));
  assert.deepEqual(pages.join(" | ").split(" | "),lines);
  assert.equal(cleanParameter("   Blue\n  7\t"),"Blue 7");
});
test("Milo's exact article and size answers never mix brands or other models",()=>{
  const {answerShop}=load("shopAssistant");
  const items=[{...product,id:"p1",company:"Paragon",article:"01",stock:{"7":2},sold:{}},{...product,id:"p2",company:"Paragon",article:"02",stock:{"7":20},sold:{}},{...product,id:"p3",company:"Bata",brand:"Bata",article:"01",stock:{"7":9},sold:{}}];
  assert.match(answerShop("Paragon article 01 size 7 stock",items,[]),/^2 available pairs/);
  assert.match(answerShop("Paragon article 99 size 7",items,[]),/No matching/);
  assert.match(answerShop("Low stock",items,[]),/2 low-stock/);
  assert.match(answerShop("what are today's sales?",items,[],new Date("2026-12-28T10:00:00Z")),/Revenue: ₹0/);
});

test("Calibrated label digit feature set covers all ten printed digits",()=>{
  const {digitExamples}=load("digitExamples");
  const {classifyGlyph}=load("digitRecognition");
  assert.deepEqual([...new Set(digitExamples.map(e=>e.digit))].sort(),["0","1","2","3","4","5","6","7","8","9"]);
  assert.ok(digitExamples.length>=50);
  for(const e of digitExamples){
    assert.match(e.bits,/^[01]{384}$/);
    const r=classifyGlyph({x:0,y:0,w:e.aspect,h:1,bits:e.bits},digitExamples);
    assert.equal(r.digit,e.digit);
  }
});
test("Real label OCR transcriptions retain printed fields and ignore metadata",()=>{
  const cases=[
    ["BATA\nArticle No: 871 - 7122\nColour: 703 - OLIVE\nSize: 8\nMRP/USP Rs. 399.00", "Bata","871-7122","Olive","8",399],
    ["SINDHE\nART: HL-011\nCLR: TEN\nMRP: 600/-\nSIZE 10","Sindhe","HL-011","TEN","10",600],
    ["B4U\nArticle: N-WALK-14\nColour: BLACK\nMRP: 1199.00\nSize: 8/42","B4U","N-WALK-14","Black","8",1199],
    ["Orose\nART NO: OFM-376\nCOL: BRONZ\nSIZE 6\nMRP: 319.9/-","Orose","OFM-376","Bronz","6",319.9]
  ];
  for(const [raw,company,article,colour,size,mrp]of cases){
    const got=parseLabelText(raw);
    assert.deepEqual([got.company,got.article,got.colour,got.size,got.mrp],[company,article,colour,size,mrp],raw);
  }
});

test("New shop calibration pack covers each observed label layout with separate verified field masks",()=>{
  const {calibrationExamples}=load("calibrationExamples");
  assert.ok(calibrationExamples.length>=40);
  assert.ok(calibrationExamples.reduce((n,e)=>n+e.fields.length,0)>=140);
  for(const brand of ["B4U","Paragon","Zengo","Walkline","Ortho Care","Redwood","Indus Gold","Walkaroo","Goodland","Gel-lite","Indus","Today","Florex"])
    assert.ok(calibrationExamples.some(e=>e.company===brand),brand);
  for(const e of calibrationExamples) {
    assert.match(e.frame,/^[0-9a-f]{576}$/);
    for(const f of e.fields){
      assert.match(f.mask,/^[0-9a-f]{384}$/);
      assert.ok(f.bounds.every(n=>n>=0&&n<=1) && f.bounds[0]<f.bounds[2] && f.bounds[1]<f.bounds[3]);
    }
    if(e.model==="Cushion")assert.ok(e.fields.every(f=>f.key!=="article"));
  }
});

test("Reference matcher verifies a changed size independently, not by the overall layout",()=>{
  const {signature,matchLabelReferences}=load("labelCalibration");
  function sample(digit) {
    const width=180,height=140,data=new Uint8ClampedArray(width*height*4).fill(255);
    const draw=(x,y,w,h)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.fill(25,(j*width+i)*4,(j*width+i)*4+3);};
    draw(9,9,160,5);draw(9,125,160,5);draw(9,9,4,120);draw(166,9,3,120);
    for(let i=0;i<19;i++)draw(20+i*7,104,2,i%3?13:17);
    for(let x=18;x<150;x+=19)draw(x,19,8,9);
    for(let y=40;y<95;y+=13)for(let x=75;x<155;x+=13)draw(x,y,6,5);
    const digits={8:["111","101","111","101","111"],3:["111","001","111","001","111"]};
    digits[digit].forEach((line,j)=>[...line].forEach((v,i)=>{if(v==="1")draw(25+i*9,42+j*9,9,9)}));
    return {data,width,height};
  }
  const im=sample(8),bounds=[.13,.29,.30,.64];
  const ref={family:"demo",company:"Example",aspect:im.width/im.height,frame:signature(im,[0,0,1,1],24,24),fields:[{key:"size",value:"8",bounds,mask:signature(im,bounds,24,16)}]};
  assert.equal(matchLabelReferences(im,[ref])?.result.size,"8");
  assert.notEqual(matchLabelReferences(sample(3),[ref])?.result.size,"8");
});

test("Spatial label reader keeps MRP, size and model in their printed columns",()=>{
  const {spatialLabelFields}=load("labelSpatial");
  const word=(text,x,y,w=42,h=22)=>({text,confidence:91,bbox:{x0:x,y0:y,x1:x+w,y1:y+h}});
  const page={blocks:[{paragraphs:[{lines:[{words:[
    word("SIZE",8,10,40),word("ART",100,10,39),word("6920",160,10,60),
    word("8",15,46,25,32),word("COL",100,50,38),word("BR",165,50,45),
    word("MRP",100,91,40),word("4",146,91,13),word("239.00",165,91,75)
  ]}]}]}]};
  const fields=spatialLabelFields(page);
  assert.deepEqual([fields.article,fields.size,fields.colour,fields.mrp],["6920","8","BR",239]);
});

test("New footwear label transcriptions support literal codes, sizes and colours",()=>{
  const cases=[
    ["ZENGO\nART: AURA-01\nCOL: BEIGE\nSIZE: 7\nMRP: 799/-","Zengo","AURA-01","Beige","7",799],
    ["WALKAROO\nWG5060 BLACK\nSIZE 10 MRP: Rs. 289.00\nBIS 6721","Walkaroo","WG5060","Black","10",289],
    ["PARAGON SOLEA\n7950L\nSIZE: 6\nRED\nMaximum Retail Price: Rs 199.50","Paragon","7950L","Red","6",199.5],
    ["TODAY\nART NO: IPAD-21\nCOLOUR: BLUE/SKY\nSIZE: 10\nMRP: 289/-\nManufactured by SAI INTERNATIONAL","Today","IPAD-21","Blue/Sky","10",289],
    ["GOODLAND\nMRP ART COLOUR\n299/- LEMON PEACH\nSIZE CONTENT ONE PAIR FOOTWEAR\n8 GOODLAND","Goodland","LEMON","Peach","8",299],
  ];
  for(const [raw,...want] of cases){
    const got=parseLabelText(raw);
    assert.deepEqual([got.company,got.article,got.colour,got.size,got.mrp],want,raw);
  }
});
test("Fresh sticker overrides a saved barcode and never inherits missing sticker details", () => {
  const {matchSticker}=load("stock");
  const old={...newProduct({company:"Indus",article:"33612",colour:"CHR",mrp:329}),id:"old",barcodes:["shared"],barcodeSizes:{SHARED:"8"}};
  const changed={source:"ocr",confidence:"high",barcode:"shared",company:"Indus",article:"6920",colour:"BR",size:"K9",mrp:239};
  const fresh=matchSticker([old],changed);
  assert.equal(fresh.product,undefined);
  assert.equal(fresh.code,"");
  assert.equal(fresh.conflict,true);
  assert.equal(fresh.size,"K9");
  const missing=matchSticker([old],{source:"ocr",confidence:"low",barcode:"shared",article:"33612"});
  assert.equal(missing.product,undefined);
  assert.equal(missing.size,"");
  const same=matchSticker([old],{...changed,article:"33612",colour:"CHR",size:"9"});
  assert.equal(same.product.id,"old");
  assert.equal(same.size,"9");
});
test("Size options, zero quantities and GST-inclusive valuation round trip",()=>{
  const {sizeCounts, priceTotals, checkCounts, suggestedSizes}=load("productDetails");
  const p={...newProduct({company:"Bata",article:"NEW",colour:"Tan",mrp:300,purchasePrice:112,sellingPrice:224}),gstRate:12,sizeOptions:["7","8","K9"]};
  const counts=sizeCounts(p,true,"8");
  assert.deepEqual(counts,{"7":0,"8":1,"K9":0});
  assert.equal(suggestedSizes.length,23);
  assert.ok(suggestedSizes.includes("14")&&suggestedSizes.includes("K5")&&suggestedSizes.includes("K13"));
  const received=preview([], [line(p,"8","",2),line(p,"K9","",1)],"in")[0];
  const reloaded=mapDbProduct({id:"new",sizes_stock:buildSizesStockPayload(received),purchase_price:112,selling_price:224});
  assert.deepEqual(sizeCounts(reloaded),{"7":0,"8":2,"K9":1});
  assert.equal(reloaded.gstRate,12);
  const totals=priceTotals(reloaded,sizeCounts(reloaded));
  assert.equal(totals.pairs,3);assert.equal(totals.purchase,336);assert.equal(totals.retail,672);
  assert.equal(totals.mrp,900);assert.equal(totals.profitPerPair,112);
  assert.equal(totals.purchaseGst,36);assert.equal(totals.retailGst,72);
  assert.throws(()=>checkCounts({"8":1.5}));
  assert.equal(load("stock").searchProduct(reloaded,"size K9"),true);
  assert.equal(load("stock").searchProduct(reloaded,"size 7"),false);
});
test("Local product colour suggestion uses foreground pixels, not the background",()=>{
  const {suggestPhotoColour}=load("photoColour");
  const w=40,h=40,data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const inside=x>=10&&x<30&&y>=10&&y<30;
    data.set(inside?[20,40,170,255]:[245,245,245,255],(y*w+x)*4);
  }
  assert.equal(suggestPhotoColour(data,w,h),"Blue");
  assert.equal(suggestPhotoColour(new Uint8ClampedArray(w*h*4).fill(245),w,h),undefined);
});

test("Gemini response preserves actual sticker identity, price and size",()=>{
  const {normalizeVisionResponse}=load("visionLabel");
  const labels=normalizeVisionResponse({labels:[
    {company:"Indus",article:"33612",model:"33612",colour:"CHR",size:"08",mrp:329,sizeOptions:[]},
    {company:"Indus",article:"6920",model:"6920",colour:"BR",size:"K9",mrp:239,sizeOptions:["K5","K9","K13","K9"]},
    {company:"B4U",article:"N-WALK-14",model:null,colour:"BLACK",size:"08/42",mrp:1199},
    {company:"Local",article:"001",size:"07",mrp:229.5,colour:"Tan"},
  ]});
  assert.equal(labels.length,4);
  assert.deepEqual(labels.map(p=>[p.article,p.colour,p.size,p.mrp]),[["33612","CHR","8",329],["6920","BR","K9",239],["N-WALK-14","BLACK","8",1199],["001","Tan","7",229.5]]);
  assert.deepEqual(labels[1].sizeOptions,["K5","K9","K13"]);
  assert.equal(labels[2].model,undefined);
});

test("Gemini unreadable sticker fields remain blank rather than invented",()=>{
  const {normalizeVisionResponse}=load("visionLabel");
  assert.deepEqual(normalizeVisionResponse({labels:[{company:null,article:"unknown",size:"not visible",mrp:null,colour:null}]}),[]);
  const [p]=normalizeVisionResponse({labels:[{article:"METRO-69",size:"2",mrp:"229/-",colour:"TAN",company:null}]});
  assert.equal(p.company,undefined);
  assert.equal(p.mrp,229);
  assert.equal(p.article,"METRO-69");
});

test("Rupee symbols never become a leading 1, but genuine thousands stay intact",()=>{
  const {parsePrintedPrice,reconcileVisionPrice,reconcileScannedPrice,needsRupeeCheck}=load("mrp");
  const {normalizeVisionResponse}=load("visionLabel");
  for(const [value,expected] of [["₹199",199],["MRP Rs. ₹ 199.00",199],["₹229/-",229],["₹1,199.00",1199],["₹1199.00",1199],["Rs 1,299.50",1299.5],["₹159.50",159.5],["₹ 1 199",undefined]])assert.equal(parsePrintedPrice(value),expected,value);
  assert.equal(reconcileVisionPrice(1199,"₹199.00"),199);
  assert.equal(reconcileVisionPrice(1229,"₹229/-"),229);
  assert.equal(reconcileVisionPrice(1159.5,"₹159.50"),159.5);
  assert.equal(reconcileVisionPrice(1199,"₹1,199.00"),1199);
  assert.equal(reconcileVisionPrice(1199,"1 199"),undefined);
  assert.equal(reconcileVisionPrice(1399,"₹199"),undefined);
  assert.equal(reconcileScannedPrice(1199,199,true),199);
  assert.equal(reconcileScannedPrice(1199,199,false),undefined);
  assert.equal(reconcileScannedPrice(1199,1199,true),1199);
  assert.equal(reconcileScannedPrice(199,1199,true),undefined);
  assert.ok(needsRupeeCheck(1199));assert.ok(!needsRupeeCheck(199));
  const [a,b]=normalizeVisionResponse({labels:[{article:"01",mrp:1199,mrpText:"₹199.00"},{article:"02",mrp:1199,mrpText:"₹1199.00"}]});
  assert.deepEqual([a.mrp,b.mrp],[199,1199]);
  assert.equal(parseLabelText("MRP: ₹199.00").mrp,199);
  assert.equal(parseLabelText("MRP: ₹1199.00").mrp,1199);
  assert.equal(parseLabelText("MRP: 1 199.00").mrp,undefined);
});

test("Real sticker rupee templates distinguish ₹ from printed digits",()=>{
  const {classifyGlyph}=load("digitRecognition");
  const {digitExamples}=load("digitExamples");
  const {currencyExamples}=load("currencyExamples");
  assert.equal(currencyExamples.length,3);
  for(const [i,e] of currencyExamples.entries()){
    const r=classifyGlyph({x:0,y:0,w:e.aspect,h:1,bits:e.bits},[...digitExamples,...currencyExamples.filter((_,j)=>i!==j)]);
    assert.equal(r.digit,"₹");
    assert.ok(r.distance<=.28&&r.margin>=.06,JSON.stringify(r));
  }
  for(const e of digitExamples){
    const r=classifyGlyph({x:0,y:0,w:e.aspect,h:1,bits:e.bits},[...digitExamples,...currencyExamples]);
    assert.equal(r.digit,e.digit);
  }
});

test("Printed price punctuation and adjacent size cells stay separate",()=>{
  const {parsePrintedPrice}=load("mrp");
  const {reconcileJoinedArticleSize}=load("visionLabel");
  assert.equal(parsePrintedPrice("349-00"),349);
  assert.equal(parsePrintedPrice("₹199,50"),199.5);
  assert.equal(parsePrintedPrice("₹1,199.00"),1199);
  const ai={source:"ai",confidence:"low",company:"B4U",article:"FL-0211",model:"FL-0211",colour:"TAN",mrp:899};
  const local={source:"ocr",confidence:"high",company:"B4U",article:"FL-02",size:"11",colour:"Tan",mrp:899,articleSizeSeparated:true};
  const fixed=reconcileJoinedArticleSize(ai,local);
  assert.deepEqual([fixed.article,fixed.model,fixed.size,fixed.mrp],["FL-02","FL-02","11",899]);
  assert.equal(reconcileJoinedArticleSize(ai,{...local,articleSizeSeparated:false}),ai);
  assert.equal(reconcileJoinedArticleSize(ai,{...local,mrp:799}),ai);
  assert.equal(reconcileJoinedArticleSize(ai,{...local,colour:"BLUE"}),ai);
  assert.equal(reconcileJoinedArticleSize({...ai,size:"8"},local).article,"FL-0211");
});

test("Sticker grid article names and colours are kept in separate cells",()=>{
  const {normalizeVisionResponse}=load("visionLabel");
  const [direct,grid,unconfirmed,modelOnly]=normalizeVisionResponse({labels:[
    {company:"Goodland",model:"LEMON",colour:"PEACH",size:"8",mrp:299,rawText:"MRP 299/- ART LEMON COLOUR PEACH SIZE 8 GOODLAND"},
    {company:"Goodland",colour:"LEMON PEACH",size:"7",mrp:299,rawText:"GOODLAND MRP ART COLOUR 299/- LEMON PEACH SIZE 7"},
    {company:"Goodland",colour:"LEMON PEACH",size:"7",mrp:399,rawText:"GOODLAND MRP ART COLOUR 299/- LEMON PEACH SIZE 7"},
    {company:"Paragon",model:"Cushion",colour:"BLUE",size:"8",mrp:149,rawText:"Cushion SIZE 8 MRP 149"},
  ]});
  assert.deepEqual([direct.article,direct.colour,grid.article,grid.colour],["LEMON","PEACH","LEMON","PEACH"]);
  assert.equal(unconfirmed.article,undefined);
  assert.equal(modelOnly.article,undefined);
  const [s]=normalizeVisionResponse({labels:[{company:"GOODLAND",colour:"LEMON PEACH",size:"8",mrp:299,
    rawText:"GOODLAND ART COLOUR 299/- LEMON PEACH SIZE 8 CONTENT ONE PAIR FOOTWEAR GOODLAND"}]});
  assert.deepEqual([s.article,s.colour],["LEMON","PEACH"]);
});

test("An unconfirmed low Gemini MRP requires review rather than silently accepting misplaced decimals",()=>{
  const {reconcileScannedPrice}=load("mrp");
  assert.equal(reconcileScannedPrice(34.9),undefined);
  assert.equal(reconcileScannedPrice(34.9,349),undefined);
  assert.equal(reconcileScannedPrice(34.9,34.9),34.9);
  assert.equal(reconcileScannedPrice(34.9,undefined,false,34.9),34.9);
  assert.equal(reconcileScannedPrice(349),349);
});

test("Independent size conflicts require a fresh review, and printed model names outrank article fallback",()=>{
  const {reconcileScannedSize,reconcilePrintedModel}=load("visionLabel");
  assert.equal(reconcileScannedSize("9","5"),"");
  assert.equal(reconcileScannedSize("05","5"),"5");
  assert.equal(reconcileScannedSize("K5",undefined),"K5");
  assert.equal(reconcileScannedSize(undefined,"8","9"),"");
  const ai={company:"Paragon",article:"1125G",model:"1125G"};
  const local={company:"Paragon",article:"1125G",model:"ParaLite"};
  assert.equal(reconcilePrintedModel(ai,local,"1125G"),"ParaLite");
  assert.equal(reconcilePrintedModel(ai,null,"1125G"),"1125G");
});

test("Focused crops correct joined size only with both cells and confirm decimal digits without guessing",()=>{
  const {reconcileFocusedCells}=load("visionLabel");
  const joined={company:"B4U",article:"FL-0211",model:"FL-0211",colour:"TAN",mrp:899};
  assert.deepEqual(reconcileFocusedCells(joined,{article:"FL-02",size:"11"}),{...joined,article:"FL-02",model:"FL-02",size:"11"});
  assert.equal(reconcileFocusedCells(joined,{article:"FL-01",size:"11"}),joined);
  assert.equal(reconcileFocusedCells({...joined,size:"8"},{article:"FL-02",size:"11"}).article,"FL-0211");
  const weak={company:"Gel-lite",article:"SALONI-5",size:"7",mrp:34.9};
  assert.equal(reconcileFocusedCells(weak,{mrp:349,mrpText:"349"}).mrp,349);
  assert.equal(reconcileFocusedCells(weak,{mrp:399,mrpText:"399"}).mrp,34.9);
  assert.equal(reconcileFocusedCells(weak,{mrp:349,mrpText:"34.9"}).mrp,34.9);
  assert.equal(reconcileFocusedCells({...weak,mrp:undefined},{mrp:349,mrpText:"349"}).mrp,349);
});
