import type { Product, Sale } from "./types";
import { getActiveSizes,getAvailableForSize,getProductAvailable } from "./inventory";
import { istDay, shiftDay, reportPreview, saleSummary, label, lowStock, money, salesInRange } from "./automation";
import { totals } from "./whatsapp";

const normalize = (s:string)=>s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}.]+/gu," ").trim().replace(/\s+/g," ");
const words = (s:string)=>" "+normalize(s)+" ";
function includesWord(hay:string,needle:string) {return words(hay).includes(words(needle).trim() ? words(needle) : "\0");}
export function answerShop(question:string,products:Product[],sales:Sale[],now=new Date()):string {
  const q=normalize(question);
  const raw=question.toLowerCase();
  const today=istDay(now);
  const size=raw.match(/(?:\bsize\b|సైజు|సైజ్)\s*[:#-]?\s*([a-z]{0,3}\d{1,2}(?:\.5)?|xs|s|m|l|xl|xxl)\b/i)?.[1]?.toUpperCase();
  const mentionedBrands=new Set(products.flatMap(p=>[p.company,p.brand]).filter(v=>v&&v.length>=2&&includesWord(q,v)).map(normalize));
  const explicitArticle=raw.match(/\b(?:article|art\.?|model)\s*(?:no\.?|number)?\s*[:#]?\s*([a-z0-9][a-z0-9-]*)\b/i)?.[1];
  const hasIdentifier=(p:Product)=>[p.article,p.model,p.nickname].some(v=>v&&v.length>=2&&includesWord(q,v));
  const identifiers=products.filter(hasIdentifier);
  const selected=products.filter(p=>{
    const brandOk=!mentionedBrands.size||[p.company,p.brand].some(b=>mentionedBrands.has(normalize(b)));
    const articleOk=explicitArticle?[p.article,p.model,p.nickname].some(v=>normalize(v)===normalize(explicitArticle)||normalize(v).startsWith(normalize(explicitArticle)+" ")&&includesWord(q,v)):
      identifiers.length?hasIdentifier(p):true;
    return brandOk && articleOk && (!!mentionedBrands.size||!!explicitArticle||identifiers.length>0);
  });
  if((explicitArticle||mentionedBrands.size||identifiers.length)&&!selected.length)
    return "No matching model/article was found. Check the brand and article number in Stock.";
  const chosen=selected.length ? selected : products;
  const pids=new Set(chosen.map(p=>p.id));
  const scoped=selected.length ? sales.filter(s=>s.productId && pids.has(s.productId)) : sales;
  const period=/\b(yesterday)\b|నిన్న/.test(raw)?{start:shiftDay(today,-1),end:shiftDay(today,-1),name:"Yesterday"}:
    /\b(week|weekly|7 days)\b|వారం/.test(raw)?{start:shiftDay(today,-6),end:today,name:"Last 7 days"}:
    /\b(month|monthly|30 days)\b|నెల/.test(raw)?{start:shiftDay(today,-29),end:today,name:"Last 30 days"}:{start:today,end:today,name:"Today"};
  const range=salesInRange(scoped,period.start+"T00:00:00+05:30",shiftDay(period.end,1)+"T00:00:00+05:30").filter(s=>!size||s.size===size);
  if(/\b(report|whatsapp|schedule|automation|automatic|alert)\b|రిపోర్ట్|వాట్సాప్/.test(raw) && /\b(schedule|automation|automatic|setup|connect|night|alert)\b/.test(raw))
    return "Nightly sales: 10:00 PM IST (10 PM yesterday to 10 PM today).\nLow-stock alerts: models and sizes falling to 3, 2 or 1 pairs.\nOpen Automation setup to check the Business API connection. Alerts run on the server, even when your phone is closed.";
  if(/\b(low|restock|reorder|running out|shortage)\b|తక్కువ|అయిపో/.test(raw)) {
    const rows=lowStock(chosen).filter(x=>!size||x.scope===size);
    if(!rows.length)return "No models or sizes have 1–3 pairs remaining"+(selected.length?" for the matching products":"")+".";
    return rows.length+" low-stock model/size entries:\n"+rows.slice(0,30).map(r=>"• "+label(r.product)+" — "+(r.scope==="model"?"All sizes":"Size "+r.scope)+": "+r.count+" left").join("\n")+(rows.length>30?"\n+"+(rows.length-30)+" more. Narrow your query by brand or article.":"");
  }
  if(/\b(out of stock|sold out|zero stock|empty)\b|స్టాక్ లేదు/.test(raw)) {
    const rows=chosen.flatMap(p=>getActiveSizes(p).filter(s=>(!size||size===s)&&getAvailableForSize(p,s)===0).map(s=>label(p)+" — size "+s));
    return rows.length?rows.length+" previously stocked sizes are sold out:\n"+rows.slice(0,30).map(r=>"• "+r).join("\n")+(rows.length>30?"\n+"+(rows.length-30)+" more.":""):"No previously stocked sizes are sold out in this selection.";
  }
  if(/\b(top|best|popular|fast moving)\b|ఎక్కువ అమ్మ/.test(raw)) {
    const data=saleSummary(range,products);
    return data.pairs?period.name+" — top selling model/size combinations:\n"+data.items.slice(0,10).map((r,i)=>(i+1)+". "+r.name+" / size "+r.size+" — "+r.quantity+" pairs").join("\n"):"No recorded sales in "+period.name.toLowerCase()+".";
  }
  if(/\b(profit|loss|margin|cost)\b|లాభం|నష్టం/.test(raw)) {
    const t=totals(range,[]);
    return period.name+"\nRevenue: "+money(t.revenue)+"\nKnown purchase cost: "+money(t.cost)+"\n"+(t.gross===null?"Gross profit cannot be calculated; "+t.missing+" pairs have missing cost.":(t.estimated?"Estimated gross profit: ":"Gross profit: ")+money(t.gross))+"\nShop expenses are not included here; use Bills & Reports for device-recorded expenses.";
  }
  if(/\b(sales|sale|sold|revenue|orders|order|today|report|weekly|monthly|yesterday|cash|upi)\b|సేల్స్|అమ్మక|ఈరోజు|రిపోర్ట్/.test(raw)) {
    const payment=/\bcash\b/.test(raw)?"Cash":/\bupi\b/.test(raw)?"UPI":undefined;
    return reportPreview(range.filter(s=>!payment||s.paymentMode===payment),products,period.name+(payment?" • "+payment:""));
  }
  if(selected.length||/\b(stock|inventory|available|availability|size|sizes|pairs|how many)\b|స్టాక్|సైజు|సైజ్/.test(raw)) {
    // Avoid silently interpreting an unknown requested article as the entire catalog.
    if(!selected.length && /\b(article|model|brand)\s+[a-z0-9-]+\b/i.test(raw))return "I couldn't find that article or model. Type the exact brand, model or article number shown in Stock.";
    const count=chosen.reduce((n,p)=>n+(size?getAvailableForSize(p,size):getProductAvailable(p)),0);
    if(!selected.length && !size)return "Current inventory: "+count+" pairs across "+products.length+" grouped articles.\nAsk for a brand, article or size to see exact availability.";
    const rows=chosen.filter(p=>size?getAvailableForSize(p,size)>0:true);
    return count+" available pairs"+(size?" in size "+size:"")+" across "+rows.length+" matching articles.\n"+rows.slice(0,24).map(p=>"• "+label(p)+": "+(size?getAvailableForSize(p,size)+" left":getActiveSizes(p).map(s=>s+"("+getAvailableForSize(p,s)+")").join(", ")||"No stock")).join("\n")+(rows.length>24?"\n+"+(rows.length-24)+" more; try an exact article.":"");
  }
  if(/\b(hi|hello|hey)\b|నమస్తే/.test(raw))return "Hello! I'm Milo, your Shoe Mart assistant. Ask about today's sales, low stock, profit, or an article and size.";
  return "I can answer questions from your Shop data. Try “Today's sales”, “Low stock”, “Paragon article 01 size 7”, “Weekly top sellers” or “Profit this month”. I won't invent answers or change your inventory.";
}
