import type { ScannedLabel } from "./types";

type Bounds=[number,number,number,number];
export type FieldKey="article"|"size"|"colour"|"mrp";
export type LabelReference={
  family:string;company:string;model?:string;aspect:number;frame:string;
  fields:{key:FieldKey;value:string|number;bounds:Bounds;mask:string}[];
};
type Pixels={data:Uint8ClampedArray|Uint8Array;width:number;height:number};

// Low-resolution, contrast-normalized character and layout signatures. These
// are derived from labelled examples, not the original photographs.
type Integral={sum:Float64Array;stride:number};
const integrals=new WeakMap<object,Integral>();
function integral(image:Pixels){
  const cached=integrals.get(image);if(cached)return cached;
  const stride=image.width+1,sum=new Float64Array(stride*(image.height+1));
  for(let y=0;y<image.height;y++){
    let row=0;
    for(let x=0;x<image.width;x++){
      const i=(y*image.width+x)*4;
      row+=.299*image.data[i]+.587*image.data[i+1]+.114*image.data[i+2];
      sum[(y+1)*stride+x+1]=sum[y*stride+x+1]+row;
    }
  }
  const v={sum,stride};integrals.set(image,v);return v;
}
export function signature(image:Pixels,bounds:Bounds,w:number,h:number) {
  const values:number[]=[];
  const [x,y,r,b]=bounds,{sum,stride}=integral(image);
  // Continuous summed-area sampling: averaging whole cells rather than
  // sampling single pixels keeps matching stable after JPEG recompression,
  // autofocus changes and camera downscaling.
  function at(px:number,py:number) {
    px=Math.max(0,Math.min(image.width,px));py=Math.max(0,Math.min(image.height,py));
    const ix=Math.min(image.width-1,Math.floor(px)),iy=Math.min(image.height-1,Math.floor(py)),fx=px-ix,fy=py-iy;
    const i=iy*stride+ix;
    return (1-fy)*((1-fx)*sum[i]+fx*sum[i+1])+fy*((1-fx)*sum[i+stride]+fx*sum[i+stride+1]);
  }
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const l=Math.max(0,Math.min(image.width-1,(x+(r-x)*i/w)*image.width)),t=Math.max(0,Math.min(image.height-1,(y+(b-y)*j/h)*image.height));
    const rr=Math.max(l+.1,Math.min(image.width,(x+(r-x)*(i+1)/w)*image.width)),bb=Math.max(t+.1,Math.min(image.height,(y+(b-y)*(j+1)/h)*image.height));
    values.push((at(rr,bb)-at(l,bb)-at(rr,t)+at(l,t))/((rr-l)*(bb-t)));
  }
  const sorted=values.slice().sort((a,b)=>a-b),lo=sorted[Math.floor(sorted.length*.08)],hi=sorted[Math.floor(sorted.length*.87)];
  if(hi-lo<18)return "f".repeat(w*h);
  return values.map(v=>Math.round(Math.max(0,Math.min(15,15*(v-lo)/(hi-lo)))).toString(16)).join("");
}
export function difference(a:string,b:string) {
  if(a.length!==b.length)return 1;
  let sum=0,ink=0;
  for(let i=0;i<a.length;i++){
    const av=parseInt(a[i],16),bv=parseInt(b[i],16);
    sum+=Math.abs(av-bv);
    ink+=Math.max(15-av,15-bv);
  }
  // Compare ink, not just large empty areas of a sticker.
  return sum/Math.max(1,ink);
}

type Match={ref:LabelReference;rect:Bounds;score:number};
function mapBounds(outer:Bounds,inner:Bounds):Bounds {
  const [x,y,r,b]=outer;
  return [x+(r-x)*inner[0],y+(b-y)*inner[1],x+(r-x)*inner[2],y+(b-y)*inner[3]];
}
export function matchLabelReferences(image:Pixels,refs:LabelReference[],regions:Bounds[]=[[0,0,1,1]]) {
  const candidates:Match[]=[];
  const approximate=new Map<LabelReference,Match>();
  for(const region of regions){
    const aspect=image.width*(region[2]-region[0])/(image.height*(region[3]-region[1]));
    const plausible=refs.filter(ref=>Math.abs(Math.log(aspect/ref.aspect))<.35);
    if(!plausible.length)continue;
    // A tightly framed sticker can still have a little surrounding box.
    for(const scale of [1,.94,.88,1.06])for(const dx of [-.035,0,.035])for(const dy of [-.035,0,.035]){
      const rect=mapBounds(region,[(1-scale)/2+dx,(1-scale)/2+dy,(1+scale)/2+dx,(1+scale)/2+dy]);
      const mask=signature(image,rect,24,24);
      for(const ref of plausible) {
        const score=difference(mask,ref.frame);
        const match={ref,rect,score};
        if(score<.25)candidates.push(match);
        if(score<(approximate.get(ref)?.score??1))approximate.set(ref,match);
      }
    }
  }
  candidates.sort((a,b)=>a.score-b.score);
  if(!candidates[0] || candidates[0].score>.08){
    // Adjust the four edges independently for a slightly different crop.
    // Only accept the same strict per-field verification after alignment.
    for(const initial of [...approximate.values()].sort((a,b)=>a.score-b.score).slice(0,5)){
      let best=initial;
      for(const fraction of [.045,.0225,.011,.0055]){
        for(let pass=0;pass<2;pass++){
          let improved=false;
          for(let edge=0;edge<4;edge++)for(const sign of [-1,1]){
            const rect=best.rect.slice() as Bounds;
            const span=edge%2===0?rect[2]-rect[0]:rect[3]-rect[1];
            rect[edge]+=sign*fraction*span;
            if(rect[2]-rect[0]<.20 || rect[3]-rect[1]<.20 || rect.some(v=>v<-.12||v>1.12))continue;
            const score=difference(signature(image,rect,24,24),best.ref.frame);
            if(score+1e-5<best.score){best={...best,rect,score};improved=true;}
          }
          if(!improved)break;
        }
      }
      if(best.score<.25)candidates.push(best);
    }
  }
  candidates.sort((a,b)=>a.score-b.score);
  const best=candidates[0];
  if(!best || best.score>.20)return;
  const other=candidates.find(c=>c.ref.family!==best.ref.family);
  if(other && other.score-best.score<.055)return;
  const result:Partial<ScannedLabel>={company:best.ref.company,brand:best.ref.company,...(best.ref.model?{model:best.ref.model}:{})};
  const scores:Partial<Record<FieldKey,number>>={};
  for(const key of ["article","size","colour","mrp"] as const){
    const readings:{value:string|number;score:number}[]=[];
    const matches=candidates.filter(c=>c.ref.family===best.ref.family&&c.score<=Math.min(.20,best.score+.075));
    // Never copy a value just because the brand/layout matches. Verify the
    // actual printed field against its own learnt character pattern.
    for(const c of matches.slice(0,30))for(const field of c.ref.fields.filter(f=>f.key===key)){
      const rect=mapBounds(c.rect,field.bounds);
      const patch=signature(image,rect,24,16);
      const score=difference(patch,field.mask);
      if(score<.22)readings.push({value:field.value,score});
    }
    readings.sort((a,b)=>a.score-b.score);
    const first=readings[0],different=readings.find(r=>r.value!==first?.value);
    // A different size/price on a visually identical box must not be copied.
    // Require very close field ink and a margin from conflicting examples.
    if(first && first.score<.11 && (!different || different.score-first.score>.035)){
      Object.assign(result,{[key]:first.value});scores[key]=first.score;
    }
  }
  return {result,scores,family:best.ref.family,score:best.score};
}
