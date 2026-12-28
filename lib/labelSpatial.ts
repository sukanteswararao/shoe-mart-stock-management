import type { Page, Word } from "tesseract.js";
import type { ScannedLabel } from "./types";
import { parseLabelText } from "./labelParser";

type Key="article"|"size"|"colour"|"mrp";
type Candidate={key:Key;value:string|number;score:number};
const clean=(s:string)=>s.toUpperCase().trim().replace(/^[\[({:]+|[\])}:,;]+$/g,"");
const anchor=(s:string):Key|undefined=>{
  const t=clean(s).replace(/[.:-]/g,"");
  if(/^(?:ART(?:ICLE)?(?:NO|NUMBER)?|STYLE(?:NO)?|MODEL(?:NO)?|ITEM(?:NO)?)$/.test(t))return "article";
  if(/^(?:SIZE|S1ZE|5IZE|SZ)$/.test(t))return "size";
  if(/^(?:COL|COLOUR|COLOR|CLR)$/.test(t))return "colour";
  if(/^(?:MRP|NIRP)$/.test(t))return "mrp";
};
function candidate(key:Key,input:string) {
  const t=clean(input);
  if(key==="size") {
    const m=t.match(/^(0?[1-9]|1[0-4])(?:\/(?:3[3-9]|4\d|50))?$/);
    return m?String(Number(m[1])):undefined;
  }
  if(key==="mrp"){
    const c=t.replace(/^(?:[₹£€¥]|RS\.?)\s*/,"").replace(/\/?-$/,"");
    if(!/^\d{2,4}(?:[.,]\d{1,2})?$/.test(c))return;
    const n=Number(c.replace(",","."));
    if(n>=20&&n<=9999)return n;
    return;
  }
  if(key==="article") {
    const s=t.replace(/[–—]/g,"-");
    return /^[A-Z0-9][A-Z0-9/-]{1,18}$/.test(s)&&!/^(?:NO|ART|ARTICLE|SIZE|COLOUR|COLOR|MRP|FOOTWEAR|LADIES|IS|TYPE|CODE|NUMBER|NET|QTY|DATE|PACK|PAIR|CM|MM|PRICE)$/.test(s)&&!/^\d{8,}$/.test(s)?s:undefined;
  }
  if(/^[A-Z][A-Z/ -]{1,24}$/.test(t) && !/^(NO|ART|MRP|SIZE|PRICE|FOOTWEAR|CONTENT|DATE|NET|QTY|PAIR|LADIES|COLOUR|COLOR)$/.test(t))return parseLabelText("Colour: "+t).colour;
}

const width=(w:Word)=>w.bbox.x1-w.bbox.x0;
const height=(w:Word)=>w.bbox.y1-w.bbox.y0;
const cy=(w:Word)=>(w.bbox.y0+w.bbox.y1)/2;

// OCR reading order often separates the columns of a sticker. Match values to
// their actual printed field heading on the page, not to the next raw text line.
export function spatialLabelFields(page:Page):Partial<ScannedLabel> {
  const words=(page.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words)))
    .filter(w=>w.text.trim()&&height(w)>0&&width(w)>0);
  const possible:Candidate[]=[];
  const headings=words.map(w=>({w,key:anchor(w.text)})).filter(v=>v.key);
  for(const {w,key:k} of headings){
    const key=k!;
    // Don't cross another field heading or pick a legal/packing line.
    for(const valueWord of words){
      if(valueWord===w||anchor(valueWord.text)||valueWord.confidence<38)continue;
      const h=Math.max(height(w),height(valueWord)),dx=valueWord.bbox.x0-w.bbox.x1;
      const row=Math.abs(cy(w)-cy(valueWord))<h*.69 && dx>=-h*.38&&dx<h*9;
      const below=valueWord.bbox.y0>=w.bbox.y1-h*.3&&valueWord.bbox.y0-w.bbox.y1<h*2.3&&
        Math.abs((valueWord.bbox.x0+valueWord.bbox.x1-w.bbox.x0-w.bbox.x1)/2)<Math.max(width(w)*.85,h*1.9);
      if(!row&&!below)continue;
      if(row && headings.some(t=>t.w!==w&&cy(t.w)>cy(w)-h*.75&&cy(t.w)<cy(w)+h*.75&&t.w.bbox.x0>w.bbox.x0&&t.w.bbox.x0<valueWord.bbox.x0))continue;
      if(below && headings.some(t=>t.w!==w&&t.w.bbox.y0>w.bbox.y0&&t.w.bbox.y0<valueWord.bbox.y0&&Math.abs(t.w.bbox.x0-w.bbox.x0)<width(w)))continue;
      if(key==="size"&&words.some(t=>/^(?:CM|MM|C[MNI])$/i.test(t.text)&&Math.abs(cy(t)-cy(valueWord))<h*.5&&t.bbox.x0>=valueWord.bbox.x1&&t.bbox.x0-valueWord.bbox.x1<h*.45))continue;
      let v=candidate(key,valueWord.text);
      if(!v)continue;
      if(key==="colour") {
        const after=words.find(t=>t!==valueWord&&Math.abs(cy(t)-cy(valueWord))<h*.4&&t.bbox.x0>=valueWord.bbox.x1&&t.bbox.x0-valueWord.bbox.x1<h*.65&&/^(BLUE|PINK|GREY|GRAY|GREEN|BROWN)$/i.test(t.text));
        if(after&&/^(SKY|MOON|DARK|LIGHT|FULL|NAVY)$/i.test(valueWord.text))v=candidate(key,valueWord.text+" "+after.text)||v;
      }
      const proximity=row?Math.max(0,1-Math.max(dx,0)/(h*9)):Math.max(0,1-(valueWord.bbox.y0-w.bbox.y1)/(h*3));
      const score= .55*(valueWord.confidence/100)+.13*(w.confidence/100)+.24*proximity+(row?.08:0);
      if(score>=.59)possible.push({key,value:v,score});
    }
  }
  const result:Partial<ScannedLabel>={};
  for(const key of ["article","size","colour","mrp"] as const){
    const ranked=possible.filter(p=>p.key===key).sort((a,b)=>b.score-a.score);
    const first=ranked[0],next=ranked.find(p=>p.value!==first?.value);
    if(first&&(!next||first.score-next.score>=.075))Object.assign(result,{[key]:first.value});
  }
  return result;
}
