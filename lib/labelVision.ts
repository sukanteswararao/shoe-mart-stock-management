import { canvasOf, neutralPaper, yellowPaper } from "./stickerImage";
import type { PSM, Worker } from "tesseract.js";
import type { ScannedLabel } from "./types";
import { parseLabelText } from "./labelParser";
import { digitMask } from "./gridOcr";
import { numericGlyphs, classifyGlyph } from "./digitRecognition";
import { digitExamples } from "./digitExamples";
import { cropLeadingRupee } from "./currencyRecognition";
import { parsePrintedPrice } from "./mrp";

type Point = {x:number;y:number};
type Bounds = [number,number,number,number];

// Estimate the four outer paper corners from solid white/yellow patches.
// Only rectify when the detected paper forms a large, plausible quadrilateral.
export function paperCorners(data:Uint8ClampedArray,w:number,h:number): Point[] | undefined {
  const step=Math.max(1,Math.round(Math.max(w,h)/350));
  let white=0,yellow=0;
  for(let y=step;y<h-step;y+=step) for(let x=step;x<w-step;x+=step){
    const i=(y*w+x)*4;
    if(neutralPaper(data[i],data[i+1],data[i+2])) white++;
    if(yellowPaper(data[i],data[i+1],data[i+2])) yellow++;
  }
  const match=yellow>white*.7 ? yellowPaper : neutralPaper;
  const corners:Point[]=[];
  const scores=[Infinity,-Infinity,-Infinity,Infinity];
  const valid=(x:number,y:number)=>{const i=(y*w+x)*4;return match(data[i],data[i+1],data[i+2]);};
  const total=w*h/step**2;
  if(Math.max(white,yellow)<total*.27) return;
  for(let y=step;y<h-step;y+=step) for(let x=step;x<w-step;x+=step) {
    if(!valid(x,y) || !valid(x-step,y) || !valid(x+step,y) || !valid(x,y-step) || !valid(x,y+step)) continue;
    const sum=x/w+y/h, diff=x/w-y/h;
    const vals=[sum,diff,sum,diff];
    for(let j=0;j<4;j++) if(j===0||j===3 ? vals[j]<scores[j] : vals[j]>scores[j]) {scores[j]=vals[j];corners[j]={x,y};}
  }
  if(corners.some(p=>!p)||corners.length!==4) return;
  const [tl,tr,br,bl]=corners;
  const area=(tl.x*tr.y+tr.x*br.y+br.x*bl.y+bl.x*tl.y-tl.y*tr.x-tr.y*br.x-br.y*bl.x-bl.y*tl.x)/2;
  if(area<w*h*.48 || area>w*h*.99 || tr.x-tl.x<w*.58 || br.x-bl.x<w*.58 ||
    bl.y-tl.y<h*.58 || br.y-tr.y<h*.58) return;
  // Avoid shaving off printed details by expanding the detected corners slightly.
  const cx=(tl.x+tr.x+br.x+bl.x)/4,cy=(tl.y+tr.y+br.y+bl.y)/4;
  return corners.map(p=>({x:Math.max(0,Math.min(w-1,cx+(p.x-cx)*1.045)),y:Math.max(0,Math.min(h-1,cy+(p.y-cy)*1.045))}));
}

export function rectifyPaper(canvas:HTMLCanvasElement) {
  const w=canvas.width,h=canvas.height;
  const ctx=canvas.getContext("2d")!;
  const original=ctx.getImageData(0,0,w,h);
  const quad=paperCorners(original.data,w,h);
  if(!quad) return canvas;
  const [a,b,c,d]=quad;
  // Keep the original pixel scale. Bilinear interpolation avoids jagged characters.
  const dist=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.y-q.y);
  const out=canvasOf((dist(a,b)+dist(d,c))/2,(dist(a,d)+dist(b,c))/2);
  const oc=out.getContext("2d")!, output=oc.createImageData(out.width,out.height), src=original.data;
  for(let y=0;y<out.height;y++){
    const v=y/(out.height-1||1);
    for(let x=0;x<out.width;x++){
      const u=x/(out.width-1||1);
      const px=(1-v)*(a.x+(b.x-a.x)*u)+v*(d.x+(c.x-d.x)*u);
      const py=(1-v)*(a.y+(b.y-a.y)*u)+v*(d.y+(c.y-d.y)*u);
      const sx=Math.min(w-2,Math.max(0,Math.floor(px))),sy=Math.min(h-2,Math.max(0,Math.floor(py)));
      const fx=Math.max(0,Math.min(1,px-sx)),fy=Math.max(0,Math.min(1,py-sy));
      const i=(y*out.width+x)*4,j=(sy*w+sx)*4;
      for(let k=0;k<3;k++)output.data[i+k]=src[j+k]*(1-fx)*(1-fy)+src[j+4+k]*fx*(1-fy)+src[j+w*4+k]*(1-fx)*fy+src[j+w*4+4+k]*fx*fy;
      output.data[i+3]=255;
    }
  }
  oc.putImageData(output,0,0);
  return out;
}

export function fieldCanvas(canvas:HTMLCanvasElement,bounds:Bounds,contrast=false) {
  const [x,y,r,b]=bounds;
  const sw=(r-x)*canvas.width,sh=(b-y)*canvas.height;
  const scale=Math.max(1,Math.min(3,100/Math.max(1,sh)));
  const out=canvasOf(sw*scale+24,sh*scale+24), ctx=out.getContext("2d")!;
  ctx.fillStyle="#fff";ctx.fillRect(0,0,out.width,out.height);
  ctx.drawImage(canvas,x*canvas.width,y*canvas.height,sw,sh,12,12,sw*scale,sh*scale);
  if(contrast) {
    const image=ctx.getImageData(0,0,out.width,out.height);
    const hist=new Uint32Array(256);
    for(let i=0;i<image.data.length;i+=4)hist[image.data[i]]++;
    const n=image.data.length/4;
    let low=0,high=255,sum=0;
    while(low<180 && (sum+=hist[low])<n*.035)low++;
    sum=0;
    while(high>90 && (sum+=hist[high])<n*.15)high--;
    if(high>low+35)for(let i=0;i<image.data.length;i+=4){
      const gray=Math.max(0,Math.min(255,(image.data[i]-low)*255/(high-low)));
      image.data[i]=image.data[i+1]=image.data[i+2]=gray;
    }
    ctx.putImageData(image,0,0);
  }
  return out;
}

// Paragon's red trademark, blue/purple product panel and red 50-year seal
// are reliable layout cues even when the small logo text is blurry.
export function paragonLayout(canvas:HTMLCanvasElement) {
  const {width:w,height:h}=canvas;
  if(w/h<.48 || w/h>.94)return "";
  const {data}=canvas.getContext("2d")!.getImageData(0,0,w,h);
  function ratio(x:number,y:number,r:number,b:number,kind:"red"|"blue"|"yellow") {
    let found=0,total=0;
    for(let j=Math.round(y*h);j<b*h;j+=3)for(let i=Math.round(x*w);i<r*w;i+=3){
      const k=(j*w+i)*4, R=data[k],G=data[k+1],B=data[k+2];total++;
      if(kind==="red" ? R>G*1.27 && R>B*1.12 && R-G>28 : kind==="blue" ? B>G*1.15 && B>R*1.12 && B-G>14 : yellowPaper(R,G,B))found++;
    }
    return found/Math.max(1,total);
  }
  const red=ratio(.055,.015,.61,.27,"red"),blue=ratio(.04,.045,.65,.38,"blue");
  const seal=ratio(.65,.015,.98,.28,"red"),yellow=ratio(.02,.02,.98,.48,"yellow");
  return red>.045 && blue>.058 && seal>.018 ? yellow>.20 ? "Cushion" : "Princess" : "";
}

// The largest printed text line inside a field is often the price or size.
// Find its band by character-scale ink rather than tiny headings/size in cm.
export function largeTextBand(canvas:HTMLCanvasElement,bounds:Bounds) {
  const [l,t,r,b]=bounds,w=canvas.width,h=canvas.height;
  const x0=Math.round(l*w),x1=Math.round(r*w),y0=Math.round(t*h),y1=Math.round(b*h);
  const {data}=canvas.getContext("2d")!.getImageData(0,0,w,h);
  const rows:number[]=[];
  for(let y=y0;y<y1;y++){
    let ink=0;
    for(let x=x0;x<x1;x++)if(data[(y*w+x)*4]<140)ink++;
    rows.push(ink/(x1-x0));
  }
  const segments:{start:number;end:number;score:number}[]=[];
  let start=-1;
  for(let i=0;i<=rows.length;i++){
    if((rows[i]||0)>.045 && (rows[i]||0)<.81){if(start<0)start=i;}
    else if(start>=0){
      if(i-start>=Math.max(4,h*.014)) {
        const mean=rows.slice(start,i).reduce((s,v)=>s+v,0)/(i-start);
        segments.push({start,end:i,score:(i-start)*Math.min(.7,mean+.20)});
      }start=-1;
    }
  }
  segments.sort((a,b)=>b.score-a.score);
  const s=segments[0];
  if(!s || s.end-s.start<(y1-y0)*.13)return bounds;
  return [l,Math.max(t,(y0+s.start-4)/h),r,Math.min(b,(y0+s.end+4)/h)] as Bounds;
}
export function identifyLayout(text:string,label:ScannedLabel) {
  const t=text.toUpperCase();
  if(/\b(?:PRINCESS|CUSHION)\b/.test(t) && /RETAIL|PARAGON|BIS/.test(t))return "paragon";
  if(/PARAGON|PARAGOL|PARALITE|SOLE\s*A|PARAG0N/.test(t) || label.company==="Paragon")return "paragonwhite";
  if(label.company==="Walkaroo" || /\bW(?:G|GR|L|C)?[0-9S]{3,7}\b/.test(t) && /(?:SIZE|BIS|MRP|6721)/.test(t))return "walkaroo";
  if(/ZENGO|AURA-\d|PURA-\d/.test(t) || label.company==="Zengo")return "zengo";
  if(/\bIPAD-\d+\b/.test(t) || label.company==="Today")return "today";
  if(/GOODLAND|MRP\s+ART\s*\[?COL|GOANTANP/.test(t))return "goodland";
  if(/GEL.?LITE|SALONI|BALONI|FINE\s+POLYME/.test(t))return "gellite";
  if(label.company==="Indus" || /INDUS\s+FOOTPRINT/.test(t))return "indus";
  if(/FLOREX|GLAM-\d/.test(t))return "florex";
  if((/\bBATA\b|\bBALA INDIA\b|\b(?:87\d|86\d|85\d)\s*[-–—]\s*\d{4}\b/.test(t) || label.company==="Bata") &&
      /PARENT\s+ART|NET\s+(?:SIZE|QUANTITY|UUANTITY)|DEPT\.?\s*PLAN|MRP\s*\/\s*USP/.test(t)) return "bata";
  if(/SINDHE|HEEL\s*TS|FLAT\s*V[S5]/.test(t) || label.company==="Sindhe")return "sindhe";
  if(/RACE\s+IN[DPU][DU]STRIES|N-?WALK-?\d|\bB4U\b/.test(t) || (/\bRACE\b/.test(t)&&/\bFL-\d{2,4}\b/.test(t)))return "b4u";
  if(/ORTHO\s*-?\s*[1I]|ORTHO.?CARE/.test(t) && !/BATA|COMFIT/.test(t))return "ortho";
  if(/(?:IG|1G|NG)\s*-\s*\d{3}/.test(t) && /MEHANDI|A-?ONE|INDUS/.test(t))return "indusgold";
  if(label.company==="Redwood" || /\bREDWOOD\b/.test(t))return "redwood";
  if(/WALKLINE|WALK\s+LINE/.test(t))return "walkline";
  if(/OROSE|OFM\s*-\s*\d{3}/.test(t))return "orose";
  return "";
}

export async function readFocusedFields(canvas:HTMLCanvasElement,worker:Worker,psm:typeof PSM,label:ScannedLabel,raw:string,visualModel="",calibratedLayout?:string) {
  // Layout similarity is not proof of brand. Unknown labels use generic OCR
  // rather than applying fixed coordinate templates from a different box.
  if (!label.company) return label;
  let layout=calibratedLayout || (visualModel ? "paragon" : identifyLayout(raw,label));
  // A Sindhe sticker often prints its brand vertically on the left. Some
  // other local brands print all product fields below the factory address.
  if(!layout && canvas.width>canvas.height*1.25){
    const strip=fieldCanvas(canvas,[.015,.055,.20,.91]);
    const rotated=canvasOf(strip.height,strip.width),ctx=rotated.getContext("2d")!;
    ctx.translate(rotated.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(strip,0,0);
    await worker.setParameters({tessedit_pageseg_mode:psm.SINGLE_LINE,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"});
    const brand=(await worker.recognize(rotated)).data.text.trim();
    if(/S[I1L]NDH[EÉ]|SINDHE|S[I1]NDH/i.test(brand))layout="sindhe";
  }
  if(!layout && canvas.width/canvas.height>.38 && canvas.width/canvas.height<1.55){
    await worker.setParameters({tessedit_pageseg_mode:psm.SINGLE_LINE,tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ"});
    const brand=(await worker.recognize(fieldCanvas(canvas,[.08,.45,.98,.78],true))).data.text;
    if(/WALKL[I1L]NE|WALKUNE|WALKLINE|WALKLNE/i.test(brand))layout="walkline";
  }
  if(!layout) return label;
  const layoutBrands:Record<string,string>={walkaroo:"Walkaroo",paragonwhite:"Paragon",paragon:"Paragon",zengo:"Zengo",today:"Today",goodland:"Goodland",gellite:"Gel-lite",indus:"Indus",florex:"Florex",sindhe:"Sindhe",ortho:"Ortho Care",b4u:"B4U",indusgold:"Indus Gold",bata:"Bata",redwood:"Redwood",walkline:"Walkline",orose:"Orose"};
  if(layoutBrands[layout]?.toUpperCase()!==label.company.toUpperCase())return label;
  const result={...label};
  // Work in the sticker coordinate system, not the camera frame.
  canvas=rectifyPaper(canvas);
  const diagnostics:string[]=[];
  async function read(bounds:Bounds,filter="",mode:PSM=psm.SINGLE_LINE,contrast=true,custom?:HTMLCanvasElement) {
    await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:filter,user_defined_dpi:"300"});
    const r=(await worker.recognize(custom || fieldCanvas(canvas,bounds,contrast))).data;
    const text=r.text.trim().replace(/\n+/g," ");
    diagnostics.push(text+" ["+Math.round(r.confidence)+"]");
    return {text,rawText:r.text,confidence:r.confidence};
  }
  function learned(bounds:Bounds,kind:"size"|"price") {
    const {width:w,height:h}=canvas,{data}=canvas.getContext("2d")!.getImageData(0,0,w,h);
    const glyphs=numericGlyphs(data,w,h,bounds);
    if(glyphs.length<(kind==="price"?2:1)||glyphs.length>(kind==="price"?6:2))return;
    const classified=glyphs.map(g=>classifyGlyph(g,digitExamples));
    if(classified.some(c=>!c || c.distance>.27 || c.margin<.035))return;
    const digits=classified.map(c=>c!.digit).join("");
    if(kind==="size"){
      if(!/^(0?[1-9]|1[0-4])$/.test(digits))return;
      return Number(digits);
    }
    const gaps=glyphs.slice(1).map((g,i)=>g.x-(glyphs[i].x+glyphs[i].w));
    const widest=Math.max(...gaps),at=gaps.indexOf(widest)+1;
    const ordinary=gaps.filter((_,i)=>i!==at-1).sort((a,b)=>a-b);
    const med=ordinary[Math.floor(ordinary.length/2)]||1;
    const fraction=glyphs.length-at;
    const hasDecimal=at>=2 && (fraction===1||fraction===2) && widest>=Math.max(2,med*1.45);
    // A clipped or smudged zero in the cents part must not multiply the price.
    if(!hasDecimal && glyphs.length>=4)return;
    const n=hasDecimal ? Number(digits.slice(0,at)+"."+digits.slice(at)) : Number(digits);
    if(n>=30&&n<=9999)return n;
  }
  async function size(bounds:Bounds){
    const trained=learned(bounds,"size");
    if(trained && (!result.size || result.size===String(trained))){result.size=String(trained);diagnostics.push("Size "+trained+" (trained digits)");return;}
    const w=canvas.width,h=canvas.height,{data}=canvas.getContext("2d")!.getImageData(0,0,w,h);
    const mask=digitMask(data,w,h,bounds,false);
    if(mask) {
      const field=canvasOf(mask.w,mask.h),ctx=field.getContext("2d")!,im=ctx.createImageData(mask.w,mask.h);
      im.data.fill(255);mask.ink.forEach((v,i)=>{if(v)im.data.fill(0,i*4,i*4+3)});
      ctx.putImageData(im,0,0);
      const r=await read(bounds,"0123456789",psm.SINGLE_WORD,false,field);
      const token=r.text.replace(/\s/g,"");
      const glyphs=numericGlyphs(data,w,h,bounds);
      const matches=glyphs.map(g=>classifyGlyph(g,digitExamples));
      const agrees=matches.length===token.length && matches.every((c,i)=>c?.digit===token[i] && c.distance<=.36 && c.margin>=.012);
      if(token.length===mask.count && /^(0?[1-9]|1[0-4])$/.test(token) && (r.confidence>=35 || r.confidence>=25 && agrees)){result.size=String(Number(token));return;}
    }
    const first=await read(bounds,"0123456789",psm.SINGLE_WORD);
    const token=first.text.replace(/\s/g,"");
    if(/^(0?[1-9]|1[0-4])$/.test(token)){
      const next=await read(bounds,"0123456789",psm.SINGLE_LINE,false);
      if(first.confidence>=55 || next.text.replace(/\s/g,"")===token)result.size=String(Number(token));
    }
  }
  async function price(bounds:Bounds,band=false){
    if(band)bounds=largeTextBand(canvas,bounds);
    const {width:w,height:h}=canvas;
    const pixels=canvas.getContext("2d")!.getImageData(0,0,w,h).data;
    const crop=cropLeadingRupee(pixels,w,h,bounds);
    bounds=crop.bounds;
    function save(n:number){
      // Don't replace a price independently verified by the glyph reader
      // with an unverified price from a different crop.
      if(result.mrpSymbolVerified && !crop.removed && result.mrp!==n)return;
      result.mrp=result.sellingPrice=n;
      if(crop.removed)result.mrpSymbolVerified=true;
    }
    const trained=learned(bounds,"price");
    if(trained && (!result.mrp || result.mrp===trained)){save(trained);diagnostics.push("MRP "+trained+" (trained digits)");return;}
    function value(text:string){
      const exact=parsePrintedPrice(text);
      if(exact!==undefined)return exact>=30&&exact<=9999?exact:undefined;
      const normalized=text.trim().replace(/^[^0-9\u20b9]+/,"");
      const n=parsePrintedPrice(normalized);
      return n!==undefined&&n>=30&&n<=9999?n:undefined;
    }
    const priceCharacters="0123456789.,/-\u20b9RsINR";
    const r=await read(bounds,priceCharacters,psm.SINGLE_LINE);
    const n=value(r.text);
    if(n!==undefined && r.confidence>=62){save(n);return;}
    const second=await read(bounds,priceCharacters,psm.SINGLE_WORD,false);
    const n2=value(second.text);
    const slashPrice=r.text.replace(/^[^0-9]+/,"").replace(/\s/g,"").match(/^(\d{2,4})\/+[-/]?$/);
    const prefix=second.text.replace(/^[^0-9]+/,"").replace(/\s/g,"");
    if(layout==="sindhe" && slashPrice && new RegExp("^"+slashPrice[1]+"[1/|-]?$").test(prefix)) {
      const printed=Number(slashPrice[1]);
      if(printed>=30&&printed<=9999){save(printed);return;}
    }
    if(n2!==undefined && (n===n2 || second.confidence>=65))save(n2);
    else if(n!==undefined && r.confidence>=30 && !result.mrp)save(n);
  }
  async function article(bounds:Bounds,pattern:RegExp){
    const r=await read(bounds,"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-");
    const clean=r.text.toUpperCase().replace(/\s/g,"").replace(/^[-]+/,"");
    if(r.confidence>=25 && pattern.test(clean))result.article=clean;
  }
  async function colour(bounds:Bounds){
    const filter="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz /-";
    const allowed=/\b(?:BLACK\/ORANGE|BLK\/ORANGE|BLUE\/SKY|BL\/SKY|LHT\/GRY|LHF\/GRY|TAN\/CRM|MOON BLUE|FULL PINK|SKY BLUE|BLACK|BLK|BLUE|PINK|GREY|GRAY|TAN|TEN|BROWN|BRN|BEIGE|RED|OLIVE|BRONZ|MEHANDI|MEHENDI|CHR|BR|BK|WHITE|NAVY|CREAM|GREEN|CHERRY|PEACH|PLUM)\b/i;
    const r=await read(bounds,filter);
    let match=r.text.match(allowed)?.[0];
    if(!match){const next=await read(bounds,filter,psm.SINGLE_WORD,false);match=next.text.match(allowed)?.[0];}
    if(match)result.colour=parseLabelText("Colour: "+match).colour;
    else if(layout==="bata" && /\b[A-Z]{1,3}OWN\b/i.test(r.text))result.colour="Brown";
  }
  async function top(bounds:Bounds,company:string) {
    const reading=await read(bounds,"",psm.SPARSE_TEXT,false);
    const parsed=parseLabelText("Company: "+company+"\n"+reading.rawText);
    for (const key of ["article","size","colour","mrp"] as const) {
      if(parsed[key] && !result[key]) Object.assign(result,{[key]:parsed[key]});
    }
    if(result.mrp)result.sellingPrice=result.mrp;
  }
  switch(layout){
    case "walkaroo": {
      result.company=result.brand="Walkaroo";
      // Four printed product fields at the top, above BIS, QR, dates and addresses.
      await top([.015,.035,.99,.30],"Walkaroo");
      const code=await read([.02,.035,.57,.18],"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",psm.SINGLE_LINE);
      const codeValue=code.text.replace(/\s/g,"").replace(/(?<=\d)S|S(?=\d)/g,"5");
      if(/^W[A-Z]{0,3}\d{3,7}$/.test(codeValue)&&code.confidence>=30)result.article=codeValue;
      await colour([.59,.045,.98,.18]);
      await size([.26,.155,.45,.285]);
      await price([.57,.155,.96,.27]);
      break;
    }
    case "paragonwhite": {
      result.company=result.brand="Paragon";
      if(/\bPARA\s*LITE\b/i.test(raw))result.model="ParaLite";
      else if(/\bSOLE\s*A\b/i.test(raw))result.model="Solea";
      const wide=canvas.width>canvas.height;
      await top([.01,.015,.99,wide?.43:.48],"Paragon");
      if(wide){
        const code=await read([.30,.025,.73,.23],"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",psm.SINGLE_LINE);
        const value=code.text.replace(/\s/g,"");
        if(/^\d{4,6}[A-Z]$/.test(value))result.article=value;
        const sideCode=await read([.23,.03,.67,.19],"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",psm.SINGLE_LINE);
        if(/^\d{4,6}[A-Z]$/.test(sideCode.text.replace(/\s/g,""))&&!/^\d{4,6}[A-Z]$/.test(result.article||""))result.article=sideCode.text.replace(/\s/g,"");
        // The wide white Paragon labels have two variants: size above or below the code.
        if(!result.size || /^M|^K/.test(result.size))await size([.12,.035,.30,.26]);
        if(!result.size || /^M|^K/.test(result.size))await size([.18,.105,.32,.26]);
        if(!result.colour)await colour([.31,.08,.96,.27]);
        await price([.69,.17,.985,.39]);
      }else{
        if(/SOLE\s*A/i.test(raw))result.model="Solea";
        await article([.115,.14,.64,.30],/^\d{4,6}[A-Z]$/);
        await size([.74,.15,.96,.33]);
        await colour([.64,.29,.96,.43]);
        await price([.12,.29,.64,.43]);
      }
      if(result.article&&!/^\d{4,6}[A-Z]$/.test(result.article)&&!/\bART(?:ICLE)?[.: ]/i.test(raw))result.article=undefined;
      break;
    }
    case "zengo":
      result.company=result.brand="Zengo";
      await top([.04,.12,.97,.64],"Zengo");
      await article([.43,.19,.94,.35],/^[A-Z]{2,10}-\d{1,5}$/);
      await colour([.43,.32,.94,.49]);
      await size([.075,.30,.33,.55]);
      await price([.46,.46,.77,.60]);
      break;
    case "today":
      // IPAD is a printed style code, not a category or a factory name.
      result.company=result.brand="Today";
      await top([.03,.015,.98,.48],"Today");
      if(!result.article)await article([.25,.025,.97,.17],/^[A-Z]{2,10}-\d{1,5}$/);
      if(!result.colour)await colour([.30,.16,.98,.32]);
      await size([.24,.28,.51,.48]);
      await price([.58,.29,.98,.49]);
      break;
    case "goodland":
      result.company=result.brand="Goodland";
      await top([.025,.04,.98,.94],"Goodland");
      if(!result.article)await article([.31,.20,.68,.50],/^[A-Z0-9-]{3,18}$/);
      if(!result.colour)await colour([.69,.21,.98,.49]);
      await size([.04,.64,.29,.96]);
      await price([.035,.24,.30,.48]);
      break;
    case "gellite":
      result.company=result.brand="Gel-lite";
      await top([.025,.015,.97,.57],"Gel-lite");
      await article([.28,.025,.96,.27],/^[A-Z]{3,10}-\d{1,3}$/);
      await colour([.27,.23,.70,.43]);
      await size([.72,.22,.97,.55]);
      await price([.31,.40,.69,.57]);
      break;
    case "indus":
      result.company=result.brand="Indus";
      await top([.02,.035,.99,.55],"Indus");
      if(!result.article)await article([.25,.05,.71,.26],/^\d{3,7}$/);
      if(!result.colour)await colour([.32,.22,.73,.40]);
      await size([.045,.16,.24,.43]);
      await price([.35,.36,.73,.54]);
      break;
    case "florex":
      result.company=result.brand="Florex";
      await top([.02,.04,.99,.95],"Florex");
      await article([.13,.23,.72,.43],/^[A-Z]{2,10}-\d{1,5}$/);
      await colour([.22,.43,.72,.67]);
      await size([.75,.44,.98,.77]);
      await price([.22,.64,.65,.87]);
      break;
    case "paragon":
      result.company=result.brand="Paragon";
      if(visualModel==="Princess" || /PRINCESS/i.test(raw))result.model="Princess";
      else if(visualModel==="Cushion" || /CUSHION/i.test(raw))result.model="Cushion";
      // The label is divided into a logo, colour strip, price/QR/size
      // row and legal text. Locate the large printed price within that row.
      const shade=raw.match(/\b(?:FULL\s*["']?\s*PINK|SKY\s+BLUE)\b/i)?.[0] || raw.match(/\b(?:BEIGE|BLUE)\b/i)?.[0];
      if(shade)result.colour=shade.replace(/[^A-Za-z ]/g,"").trim().toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
      if(!shade || (result.model==="Princess" && /^blue$/i.test(shade))){
        await colour([.06,.328,.62,.427]);
        if(result.model==="Princess" && /^blue$/i.test(result.colour||"") && /SKY[\s\W_]*B[L1I]UE/i.test(raw))result.colour="Sky Blue";
      }
      await size([.79,.49,.99,.68]);
      if(!result.size)await size([.815,.525,.985,.675]);
      await price([.095,.52,.38,.77],true);
      if(!/\bART(?:ICLE)?[ .:-]*(?:NO[ .:-]*|:)/i.test(raw))result.article=undefined;
      break;
    case "sindhe":
      result.company=result.brand="Sindhe";
      await article([.30,.065,.72,.285],/^[A-Z]{2}-\d{2,4}$/);
      await colour([.31,.43,.67,.64]);
      await price([.35,.575,.585,.81]);
      await size([.70,.51,.97,.91]);
      break;
    case "ortho":
      result.company=result.brand="Ortho Care";
      await article([.28,.075,.79,.39],/^ORTHO-\d{1,3}$/);
      await colour([.29,.34,.75,.58]);
      await price([.295,.565,.74,.77]);
      await size([.76,.20,.95,.70]);
      break;
    case "b4u":
      // Both observed styles use the Race Industries label. Require actual
      // brand/type evidence, never use the manufacturer address as the name.
      if(/B4U|RACE\b|N-?WALK-?\d/i.test(raw))result.company=result.brand="B4U";
      if(canvas.width>canvas.height){
        const previousArticle=result.article,previousSize=result.size;
        result.article=undefined;result.size=undefined;
        await article([.245,.005,.72,.38],/^[A-Z]{2}-\d{2,4}$/);
        await colour([.246,.365,.73,.51]);
        await price([.31,.50,.72,.65]);
        await size([.73,.015,.985,.63]);
        if(result.article&&result.size)result.articleSizeSeparated=true;
        else {result.article ||= previousArticle;result.size ||= previousSize;}
      }else{
        await article([.27,.045,.975,.22],/^N-?WALK-\d{1,3}$/);
        if(result.article?.startsWith("NWALK-"))result.article="N-"+result.article.slice(1);
        await colour([.26,.225,.98,.32]);
        await price([.30,.31,.96,.405]);
        // The large 8/42-style print is an explicit UK/EU pair. Reading
        // the whole pair prevents recognition of the slash as a size 1.
        const pair=raw.match(/\b(0?[1-9]|1[0-4])\s*[/|]\s*(3[3-9]|4\d|50)\b/);
        if(pair)result.size=String(Number(pair[1]));
        else {
          const reading=await read([.27,.65,.77,.80],"0123456789/",psm.SINGLE_LINE,false);
          const match=reading.text.match(/(0?[1-9]|1[0-4])\s*\/\s*(3[3-9]|4\d|50)/);
          if(match)result.size=String(Number(match[1]));
          else await size([.30,.64,.49,.80]);
        }
      }
      break;
    case "indusgold":
      result.company=result.brand="Indus Gold";
      await article([.33,.035,.79,.30],/^IG-\d{2,4}$/);
      await colour([.30,.25,.82,.50]);
      await size([.035,.14,.30,.56]);
      await price([.39,.50,.76,.67]);
      break;
    case "bata":
      result.company=result.brand="Bata";
      if(/DEPT\.?\s*PLAN|PARENT ARTICLE NO/i.test(raw) && !/MRP\s*\/\s*USP/i.test(raw)){
        await article([.54,.385,.92,.465],/^\d{3}-\d{4}$/);
        await colour([.66,.335,.83,.395]);
        await size([.879,.11,.967,.213]);
        await price([.62,.465,.80,.56]);
      }else{
        await article([.355,.445,.72,.53],/^\d{3}-\d{4}$/);
        await colour([.345,.39,.73,.46]);
        await size([.925,.37,.975,.46]);
        await price([.39,.68,.61,.765]);
      }
      break;
    case "redwood":
      result.company=result.brand="Redwood";
      await article([.14,.15,.61,.37],/^R-\d{3,5}$/);
      await size([.66,.22,.99,.68]);
      await price([.22,.49,.52,.73]);
      if(!result.colour){
        const strip=fieldCanvas(canvas,[.80,.15,.99,.73]); const rot=canvasOf(strip.height,strip.width),rc=rot.getContext("2d")!;
        rc.translate(0,rot.height);rc.rotate(-Math.PI/2);rc.drawImage(strip,0,0);
        const c=await read([0,0,1,1],"ABCDEFGHIJKLMNOPQRSTUVWXYZ",psm.SINGLE_LINE,false,rot);
        if(/^(TAN|BLACK|BLUE|GREY|BROWN)$/.test(c.text))result.colour=parseLabelText("Colour: "+c.text).colour;
      }
      break;
    case "walkline":
      result.company=result.brand="Walkline";
      await article([.26,.585,.94,.76],/^[A-Z]{2,10}(?:-[A-Z]{1,3})?-\d{1,4}$/);
      await colour([.43,.68,.80,.80]);
      await price([.53,.75,.84,.89]);
      await size([.55,.855,.80,.98]);
      break;
    case "orose":
      result.company=result.brand="Orose";
      await article([.27,.45,.70,.58],/^OFM-\d{3,5}$/);
      await colour([.27,.54,.73,.67]);
      await size([.74,.53,.94,.76]);
      await price([.34,.72,.66,.84]);
      break;
  }
  await worker.setParameters({tessedit_char_whitelist:""});
  result.rawText=[label.rawText,"Focused fields ("+layout+"): "+diagnostics.join(" | ")].filter(Boolean).join("\n");
  return result;
}
