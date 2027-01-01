/** Suggest a dominant foreground colour only when the object is clearly separated
 * from the background. No known product data or reference sticker is consulted. */
export function suggestPhotoColour(data: Uint8ClampedArray, width:number,height:number): string | undefined {
  if(width<8||height<8)return;
  const at=(x:number,y:number)=>Array.from(data.slice((y*width+x)*4,(y*width+x)*4+3));
  const distance=(a:number[],b:number[])=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const border:number[][]=[];
  for(let i=0;i<width;i+=Math.max(1,Math.floor(width/20)))border.push(at(i,0),at(i,height-1));
  for(let i=0;i<height;i+=Math.max(1,Math.floor(height/20)))border.push(at(0,i),at(width-1,i));
  const bg=[0,1,2].map(i=>border.map(p=>p[i]).sort((a,b)=>a-b)[Math.floor(border.length/2)]);
  if(border.filter(p=>distance(p,bg)<55).length/border.length<.65)return;
  function classify([r,g,b]:number[]) {
    const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
    if(max<65)return "Black";
    if(min>215 && delta<42)return "White";
    if(delta<23)return "Grey";
    if(r>g*1.12&&r>b*1.2&&g>b*1.13)return max>140?"Tan":"Brown";
    if(r>g*1.25&&r>b*1.2)return "Red";
    if(r>g*1.16&&b>g*1.15)return max>160?"Pink":"Purple";
    if(b>r*1.16&&b>g*1.04)return "Blue";
    if(g>r*1.12&&g>b*1.12)return "Green";
    if(r>180&&g>155&&b<g*.74)return "Yellow";
    if(r>g&&g>b&&max>160&&delta<65)return "Beige";
    return undefined;
  }
  const counts=new Map<string,number>();let foreground=0,total=0;
  for(let y=Math.floor(height*.1);y<height*.9;y++)for(let x=Math.floor(width*.1);x<width*.9;x++){
    total++;const rgb=at(x,y);
    if(distance(rgb,bg)<55)continue;
    foreground++;const colour=classify(rgb);
    if(colour)counts.set(colour,(counts.get(colour)||0)+1);
  }
  if(foreground<total*.12)return;
  const best=[...counts].sort((a,b)=>b[1]-a[1])[0];
  return best && best[1]/foreground>=.58?best[0]:undefined;
}
