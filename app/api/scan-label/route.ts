import { NextRequest, NextResponse } from "next/server";

/**
 * Optional Vision AI label extraction endpoint.
 * If GEMINI_API_KEY is configured in the environment, it uses Gemini Flash vision
 * to read messy/handwritten shoe box stickers & loose-item cover labels with high accuracy.
 * Otherwise, it returns { available: false } cleanly and the client uses on-device
 * Tesseract OCR + barcode decoding with zero errors.
 */
export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ available: false }, { status: 200 });
  }

  try {
    const body = (await req.json()) as { imageBase64?: string; mimeType?: string };
    const imageBase64 = body?.imageBase64;
    const mimeType = body?.mimeType || "image/jpeg";

    if (!imageBase64) {
      return NextResponse.json({ error: "Missing image data" }, { status: 400 });
    }

    const prompt = `Extract footwear box or loose cover label fields from this photo. Return ONLY valid JSON with keys:
{
  "company": string | null,
  "model": string | null,
  "article": string | null,
  "size": string | null,
  "mrp": number | null,
  "purchasePrice": number | null,
  "colour": string | null,
  "category": "Slippers" | "Sandals" | "Shoes" | "Loafers" | "Clogs" | "Kids Footwear" | "Other"
}
Rules:
- Read Indian footwear labels (Paragon, Bata, Campus, Walkaroo, Relaxo, VKC, etc.).
- Extract size without prefix like "7", "8", "10", "K8", "M3".
- Extract MRP or Rate as a plain number.`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: imageBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) {
      return NextResponse.json({ available: false, reason: "vision-api-error" }, { status: 200 });
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText);

    return NextResponse.json({ available: true, parsed }, { status: 200 });
  } catch {
    return NextResponse.json({ available: false, reason: "parse-error" }, { status: 200 });
  }
}
