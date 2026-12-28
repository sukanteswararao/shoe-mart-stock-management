export type Region = { x:number; y:number; w:number; h:number };
export const whole: Region = {x:0,y:0,w:1,h:1};
export const clamp = (v:number,min=0,max=1)=>Math.max(min,Math.min(max,v));

export function canvasOf(width:number,height:number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1,Math.round(width));
  canvas.height = Math.max(1,Math.round(height));
  return canvas;
}

export function toPhoto(canvas:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(
    blob=>blob ? resolve(blob) : reject(Error("Unable to capture the sticker.")), "image/jpeg",0.96));
}

// Crop in source pixels so small characters are not lost to display scaling.
export async function cropPhoto(file:Blob, box:Region) {
  const image = await createImageBitmap(file);
  try {
    const w = box.w*image.width, h = box.h*image.height;
    if (w < 48 || h < 34) throw Error("Move closer or select a larger area.");
    const scale = Math.min(1,2400/Math.max(w,h));
    const canvas = canvasOf(w*scale,h*scale);
    canvas.getContext("2d")!.drawImage(image,box.x*image.width,box.y*image.height,w,h,0,0,canvas.width,canvas.height);
    return toPhoto(canvas);
  } finally { image.close(); }
}

export function yellowPaper(r:number,g:number,b:number) {
  return r>140 && g>115 && b<g*.69 && r<g*1.23 && g-b>46;
}
export function neutralPaper(r:number,g:number,b:number) {
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b);
  return lo>102 && hi-lo<43 && g>121 && r>120;
}
export function paperColour(r:number,g:number,b:number) {return neutralPaper(r,g,b) || yellowPaper(r,g,b);}

// Find light paper with dark printing. A small closing operation joins regions
// separated by table rules without joining neighbouring shoe boxes.
export function stickerRegions({data,width:w,height:h}: Pick<ImageData,"data"|"width"|"height">) {
  const n=w*h, dark=new Uint8Array(n), boxes:Region[]=[];
  for(const paper of [neutralPaper,yellowPaper]) {
  const light=new Uint8Array(n), mask=new Uint8Array(n);
  for(let i=0;i<n;i++) {
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2];
    if (paper(r,g,b)) light[i]=1;
    if (g<126 && r<155 && b<155) dark[i]=1;
  }
  // Join small gaps in printed paper, including the yellow Paragon labels.
  const reach=Math.max(1,Math.round(Math.max(w,h)/180));
  for(let y=reach;y<h-reach;y++) for(let x=reach;x<w-reach;x++){
    const k=y*w+x;
    mask[k]=light[k] || (light[k-reach] && light[k+reach]) || (light[k-w*reach] && light[k+w*reach]);
  }
  const queue=new Int32Array(n);
  for(let k=0;k<n;k++){
    if (!mask[k]) continue;
    let x1=w,x2=0,y1=h,y2=0,end=1;
    queue[0]=k;
    mask[k]=0;
    for(let a=0;a<end;a++){
      const i=queue[a],x=i%w,y=Math.floor(i/w);
      x1=Math.min(x1,x);y1=Math.min(y1,y);x2=Math.max(x2,x);y2=Math.max(y2,y);
      for(const j of [i-1,i+1,i-w,i+w]) if(mask[j]) {queue[end++]=j;mask[j]=0;}
    }
    const bw=x2-x1+1,bh=y2-y1+1,area=bw*bh;
    if(area<n*.0025 || end<area*.37 || bw/bh<.34 || bw/bh>3.5 || bw<19 || bh<15) continue;
    let ink=0,edges=0;
    for(let y=y1;y<=y2;y++) for(let x=x1;x<=x2;x++) {
      const i=y*w+x;
      ink+=dark[i];
      if(dark[i] && !dark[i-1]) edges++;
    }
    if(ink<area*.018 || edges<bh*1.5) continue;
    const pad=Math.max(2, Math.round(Math.min(bw,bh)*.025));
    const x=clamp((x1-pad)/w),y=clamp((y1-pad)/h);
    boxes.push({x,y,w:clamp((x2+pad+1)/w)-x,h:clamp((y2+pad+1)/h)-y});
  }
  }
  // A connected background covering nearly the full shelf is not a label.
  const small=boxes.filter(b=>b.w*b.h<.65);
  const candidates=small.length>1 ? small : boxes;
  candidates.sort((a,b)=>b.w*b.h-a.w*a.h);
  return candidates.filter((b,i)=>!candidates.slice(0,i).some(a=>b.x+b.w/2>a.x && b.x+b.w/2<a.x+a.w &&
    b.y+b.h/2>a.y && b.y+b.h/2<a.y+a.h)).slice(0,24);
}

export async function locateStickers(file: Blob) {
  const image = await createImageBitmap(file);
  try {
    const scale=Math.min(1,1200/Math.max(image.width,image.height));
    const canvas=canvasOf(image.width*scale,image.height*scale);
    const ctx=canvas.getContext("2d")!;
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return stickerRegions(ctx.getImageData(0,0,canvas.width,canvas.height));
  } finally {image.close();}
}

export class ChooseSticker extends Error {
  constructor(public regions:Region[]) {super("Select one sticker");}
}

export async function isolateSticker(file:Blob) {
  const boxes = await locateStickers(file);
  const first=boxes[0];
  if(!first) return file;
  const area=first.w*first.h;
  if(area>.65) return file;
  if(boxes.length>1 && (area<.14 || boxes[1].w*boxes[1].h>area*.24)) throw new ChooseSticker(boxes);
  if(area<.045) throw new ChooseSticker(boxes);
  // Keep a little context around the sticker when it is the only one.
  return cropPhoto(file,first);
}

// Capture what the user sees within the brackets, accounting for object-fit:cover.
export function captureArea(width:number,height:number,viewW:number,viewH:number,zoom=1) {
  const scale=Math.max(viewW/width,viewH/height)*zoom;
  const w=viewW*.94/scale,h=viewH*.94/scale;
  return {x:(width-w)/2,y:(height-h)/2,w,h};
}

export function framedCanvas(video:HTMLVideoElement,zoom=1,canvas=canvasOf(1,1)) {
  if (!video.videoWidth || !video.clientWidth) throw Error("Wait for the camera to focus.");
  const {x,y,w,h}=captureArea(video.videoWidth,video.videoHeight,video.clientWidth,video.clientHeight,zoom);
  if(canvas.width!==Math.round(w)) canvas.width=Math.round(w);
  if(canvas.height!==Math.round(h)) canvas.height=Math.round(h);
  canvas.getContext("2d")!.drawImage(video,x,y,w,h,0,0,canvas.width,canvas.height);
  return canvas;
}

export async function captureSticker(video:HTMLVideoElement,zoom=1) {
  return toPhoto(framedCanvas(video,zoom));
}
