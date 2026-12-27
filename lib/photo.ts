// Keep full resolution for sticker OCR. Only compress the optional stored thumbnail.
export async function compressPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) { bitmap.close(); throw Error("Cannot prepare this photo."); }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve,type,0.8));
  const webp = await encode("image/webp");
  const output = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!output) throw Error("Try another photo.");
  return output;
}
