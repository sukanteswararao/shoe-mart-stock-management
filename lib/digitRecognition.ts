// Compact digit recognition trained from printed footwear labels. Features
// contain isolated character shapes only; no article numbers or photo data.
export type Glyph = {x:number;y:number;w:number;h:number;bits:string};
export type DigitExample={digit:string;aspect:number;bits:string};
type Bounds=[number,number,number,number];

// Local contrast threshold for dark ink against white or yellow paper.
export function numericGlyphs(data:Uint8ClampedArray,width:number,height:number,bounds:Bounds) {
  const [l,t,r,b]=bounds;
  const left=Math.max(0,Math.round(l*width)),top=Math.max(0,Math.round(t*height));
  const w=Math.min(width-left,Math.round(r*width)-left),h=Math.min(height-top,Math.round(b*height)-top);
  if(w<4||h<4)return [];
  const gray=new Uint8Array(w*h),hist=new Uint32Array(256);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=((y+top)*width+x+left)*4,k=y*w+x;
    gray[k]=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);hist[gray[k]]++;
  }
  // Otsu separates foreground from paper, including faded printing.
  let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
  let count=0,partial=0,score=-1,threshold=128;
  for(let i=0;i<255;i++){
    count+=hist[i];partial+=hist[i]*i;
    if(!count || count===w*h)continue;
    const delta=partial/count-(sum-partial)/(w*h-count);
    const value=count*(w*h-count)*delta*delta;
    if(value>score){score=value;threshold=i;}
  }
  threshold=Math.min(190,threshold);
  const mask=gray.map(v=>Number(v<=threshold));
  const parts:{x:number;y:number;w:number;h:number;points:number[]}[]=[];
  for(let k=0;k<mask.length;k++){
    if(!mask[k])continue;
    const points=[k];mask[k]=0;let x0=w,x1=0,y0=h,y1=0;
    for(let i=0;i<points.length;i++){
      const p=points[i],x=p%w,y=Math.floor(p/w);
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
        const j=p+dy*w+dx;if(mask[j]){mask[j]=0;points.push(j)}
      }
    }
    const pw=x1-x0+1,ph=y1-y0+1;
    if(ph<Math.max(3,h*.12)||pw<2||pw>ph*1.15||points.length<pw*ph*.12)continue;
    // Ignore box borders and circles touching more than one side of the field.
    if((x0===0||x1===w-1)&&(y0===0||y1===h-1))continue;
    parts.push({x:x0,y:y0,w:pw,h:ph,points});
  }
  if(!parts.length)return [];
  const tallest=Math.max(...parts.map(p=>p.h));
  const major=parts.filter(p=>p.h>=tallest*.69);
  // Pick the largest aligned line, preventing dates/centimetres from becoming prices.
  const groups=major.map(p=>major.filter(q=>Math.abs(q.y+q.h-p.y-p.h)<tallest*.31));
  const group=groups.sort((a,b)=>b.length-a.length || Math.max(...b.map(p=>p.h))-Math.max(...a.map(p=>p.h)))[0].sort((a,b)=>a.x-b.x);
  return group.map(p=>{
    const bitmap=new Uint8Array(p.w*p.h);
    for(const i of p.points)bitmap[(Math.floor(i/w)-p.y)*p.w+i%w-p.x]=1;
    let bits="";
    // Sample proportional cells with small majority threshold.
    for(let y=0;y<24;y++)for(let x=0;x<16;x++){
      let filled=0,total=0;
      const minX=Math.floor(x*p.w/16),maxX=Math.max(minX+1,Math.ceil((x+1)*p.w/16));
      const minY=Math.floor(y*p.h/24),maxY=Math.max(minY+1,Math.ceil((y+1)*p.h/24));
      for(let j=minY;j<Math.min(maxY,p.h);j++)for(let i=minX;i<Math.min(maxX,p.w);i++){
        filled+=bitmap[j*p.w+i];total++;
      }
      bits+=filled/total>.40?"1":"0";
    }
    return {x:p.x+left,y:p.y+top,w:p.w,h:p.h,bits};
  });
}

export function classifyGlyph(glyph:Glyph,examples:DigitExample[]) {
  const costs=new Map<string,number>();
  for(const e of examples){
    let best=Infinity;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      let diff=0,ink=0;
      for(let y=0;y<24;y++)for(let x=0;x<16;x++){
        const a=glyph.bits[y*16+x]==="1";
        const i=x+dx,j=y+dy;
        const b=i>=0&&i<16&&j>=0&&j<24&&e.bits[j*16+i]==="1";
        diff+=Number(a!==b);ink+=Number(a||b);
      }
      best=Math.min(best,diff/Math.max(1,ink)+Math.abs(Math.log((glyph.w/glyph.h)/e.aspect))*.12+(Math.abs(dx)+Math.abs(dy))*.008);
    }
    costs.set(e.digit,Math.min(costs.get(e.digit)??Infinity,best));
  }
  const [first,second]=[...costs].sort((a,b)=>a[1]-b[1]);
  if(!first)return;
  return {digit:first[0],distance:first[1],margin:(second?.[1]??1)-first[1]};
}
