import type { Worker, PSM } from "tesseract.js";
import type { ScannedLabel } from "./types";
import { canvasOf } from "./stickerImage";
import { cropLeadingRupee } from "./currencyRecognition";
import { parsePrintedPrice } from "./mrp";

type Bounds = [number,number,number,number];

// On tall ruled stickers find the size/price row using its actual printed
// separators. Sample across the middle to tolerate skew and dark box edges.
export function priceRow(data:Uint8ClampedArray, w:number,h:number): Bounds | undefined {
  const lines:number[]=[];
  for(let y=0;y<h*.69;y++) {
    let hits=0;
    for(let col=0;col<50;col++) {
      const x=Math.floor(w*(.17+col*.013));
      for(let d=-.011;d<.012;d+=.002) {
        if(data[(Math.round(y+d*w)*w+x)*4]<105) {hits++;break;}
      }
    }
    if(hits<46) continue;
    if(!lines.length || y-lines.at(-1)!>h*.045) lines.push(y);
    else lines[lines.length-1]=y;
  }
  for(let i=2;i<lines.length;i++) {
    const [a,b,c]=lines.slice(i-2,i+1);
    const gap=c-b;
    if(b<h*.25 || b>h*.46 || gap<h*.1 || gap>h*.21 || Math.abs(b-a-gap)>gap*.25) continue;
    return [.05,(b-.01*w)/h,.95,(c-.01*w)/h];
  }
}

// Isolate the large digits from the smaller headings, underline, grid and
// trailing /-. Close narrow white gaps left by worn ink or a crease first.
export function digitMask(data:Uint8ClampedArray,width:number,height:number,bounds:Bounds,price:boolean) {
  const [left,top,right,bottom]=bounds.map((v,i)=>Math.round(v*(i%2?height:width)));
  const w=right-left,h=bottom-top;
  const mask=new Uint8Array(w*h);
  for(let x=1;x<w-1;x++) {
    let last=-h;
    for(let y=1;y<h-1;y++) {
      if(data[((top+y)*width+left+x)*4]>=119) continue;
      if(y-last<=Math.ceil(h*(price?.105:.035))) {
        for(let r=last+1;r<y;r++) mask[r*w+x]=1;
      }
      last=y;
      mask[y*w+x]=1;
    }
  }
  const parts:{x:number;y:number;w:number;h:number;pixels:number[]}[]=[];
  for(let k=0;k<mask.length;k++) {
    if(!mask[k]) continue;
    const pixels=[k];
    let x1=w,y1=h,x2=0,y2=0;
    mask[k]=0;
    for(let i=0;i<pixels.length;i++) {
      const p=pixels[i], x=p%w,y=Math.floor(p/w);
      x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
      for(const j of [p-1,p+1,p-w,p+w]) if(mask[j]) {mask[j]=0;pixels.push(j);}
    }
    const ph=y2-y1+1,pw=x2-x1+1;
    if(ph<h*.28 || pw<ph*.15 || pw>ph*1.25 || pixels.length<ph*pw*.15) continue;
    parts.push({x:x1,y:y1,w:pw,h:ph,pixels});
  }
  const tallest=Math.max(...parts.map(p=>p.h));
  const digits=parts.filter(p=>p.h>=tallest*.78).sort((a,b)=>a.x-b.x);
  // A diagonal slash has little ink and no closed strokes.
  const end=digits.at(-1);
  if(price && end && end.w/end.h<.48 && end.pixels.length<end.h*end.w*.55) digits.pop();
  if(digits.length<(price?3:1) || digits.length>(price?5:2)) return;
  const minY=Math.min(...digits.map(p=>p.y));
  const minX=digits[0].x;
  if(digits.some(p=>p.y-minY>tallest*.28)) return;
  const outW=digits.at(-1)!.x+digits.at(-1)!.w-minX+32;
  const outH=Math.max(...digits.map(p=>p.y+p.h))-minY+32;
  const ink=new Uint8Array(outW*outH);
  for(const part of digits) for(const p of part.pixels)
    ink[(Math.floor(p/w)-minY+16)*outW+p%w-minX+16]=1;
  return {ink,w:outW,h:outH,count:digits.length};
}

export async function checkGrid(canvas:HTMLCanvasElement,worker:Worker,psm:typeof PSM,
  result:ScannedLabel,text:string) {
  const {width:w,height:h}=canvas;
  const indus=w>h && (result.company==="Indus" || /FOOTPRINT|LADIES/i.test(text)) && /\b(?:COL|ART|SIZE)\b/i.test(text);
  const tall=h>w*1.1 && /ART\s*N[O0]|COMMODITY|COLOU?R/i.test(text);
  if(!indus && !tall) return result;
  const {data}=canvas.getContext("2d")!.getImageData(0,0,w,h);
  const row=tall && priceRow(data,w,h);
  if(!indus && !row) return result;
  async function read(bounds:Bounds,price=false) {
    const crop=price?cropLeadingRupee(data,w,h,bounds):{bounds,removed:false};
    bounds=crop.bounds;
    const mask=digitMask(data,w,h,bounds,price);
    if(!mask) return;
    const field=canvasOf(mask.w,mask.h);
    const ctx=field.getContext("2d")!;
    const image=ctx.createImageData(mask.w,mask.h);
    image.data.fill(255);
    mask.ink.forEach((black,i)=>{if(black) image.data.fill(0,i*4,i*4+3);});
    ctx.putImageData(image,0,0);
    for(const layout of [psm.SINGLE_LINE,psm.RAW_LINE]) {
      await worker.setParameters({tessedit_pageseg_mode:layout,tessedit_char_whitelist:price?"0123456789\u20b9":"0123456789"});
      const scan=(await worker.recognize(field)).data;
      const digits=scan.text.trim();
      const n=price?parsePrintedPrice(digits):/^\d+$/.test(digits)?Number(digits):undefined;
      if(digits.length===mask.count && n!==undefined && scan.confidence>=60){
        if(price&&crop.removed&&n>=100)result.mrpSymbolVerified=true;
        return n;
      }
    }
  }
  const size=await read(row?[.23,row[1]+.012,.495,row[3]-.014]:[.052,.211,.265,.485]);
  if(size && size<=14) result.size=String(size);
  if(row) {
    const price=await read([.565,row[1]+.04,.927,row[3]-.009],true);
    if(price && price>=100) result.sellingPrice=result.mrp=price;
  }
  return result;
}
