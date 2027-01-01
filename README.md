# Shoe Mart

## Shop workflow

- **Scan In** reads printed labels. Keep the entire sticker in frame. Check company, article, colour, size and MRP before adding to the pending list. The selling price starts at MRP for a new product. Only Confirm Stock In saves the batch.
- **Loose +** takes a product photo, model, colour and sticker rate. The size buttons increment counts. Add size accepts values such as 6.5 and XL.
- **Sell** prepares a draft. Select Cash or UPI and confirm the final price. UPI receipt verification is manual. This app records sales and does not process payments.
- **Bills & Reports** shows today and rolling 7 and 30 day totals. Custom ranges include both dates. Reports include current stock and device-local expenses. WhatsApp opens a draft for the operator to send.

## Storage and setup

Keep the existing Supabase configuration, products, sales and slippers-photos bucket. The InventoryItem adapter in lib/inventory.ts exposes available sizes as received minus sold. Existing product IDs, size maps and price history remain in place. Box keys use company, article and colour. Loose keys use model and colour. New writes also store groupKey and updatedAt in sizes_stock.meta. The optional supabase-upgrade.sql adds a uniqueness guard for newly keyed rows and a payment_mode column. Before that column exists the app uses a reversible payment suffix in product_name. Old bills without a mode remain unrecorded.

Set NEXT_PUBLIC_REPORT_PHONE in the deployment environment for a default WhatsApp recipient, or enter the recipient in the report sheet. Ten-digit numbers use the India country code. Use HTTPS for live phone cameras. The OCR engine downloads its English recognition data on first use. If GEMINI_API_KEY is configured, incomplete scans may also use server-side vision.

Run `node --test tests/stock.test.mjs` for the in-memory shop tests. Use Try sample sticker for a read-only preview. For manual OCR checks, upload tests/fixtures/sample-box.jpg (Paragon 01, Black, 8, ₹599) and tests/fixtures/check-angle.jpg (Bata 821-4023, Brown, 10, ₹1,299). Cancel each review to leave stock unchanged.

## Gemini Vision setup and photo checks

1. Create a Gemini API key at https://aistudio.google.com/apikey. Keep it private.
2. Add `GEMINI_API_KEY=your_key_here` to the existing `.env.local` (do not replace other settings). Optionally set `GEMINI_MODEL` to a supported Gemini vision model; see `gemini.env.example`. Never prefix the key with `NEXT_PUBLIC_`.
3. Restart the local app. Scan In / Photo + shows the configured Gemini status. The app sends the current image to Gemini first and falls back to local OCR if the provider is unavailable or some fields are missing. Review all detected values before saving. Multiple stickers must be cropped to one for normal stock entry.
4. Run `node tests/vision-photos.mjs` with the local server on port 3191. This checks every image in the project root without saving inventory. To use another folder or port, run `node tests/vision-photos.mjs "C:\\path\\to\\photos" http://127.0.0.1:3191`. The private report lists extracted labels, missing fields, and selected manually verified checkpoints. A filled field is not proof of accuracy; compare other outputs against the original labels. API usage may consume quota.

For mobile use, upload or capture a clear photo of the entire sticker; crop to a single label if several boxes are in frame. The browser needs HTTPS to use live camera capture on a phone (localhost is allowed on the device itself).

The scanner performs a focused second read for ambiguous joined article/size cells and difficult MRP cells. A conflicting size or unclear price requires review rather than guessing. The crop picker supports both detected labels and manual selection. For name-only labels, use the printed model as a shop article only after review. The browser OCR fallback may need to download its worker/language resources on first use.

Local QA on 1 January 2027 processed all 24 private sticker photos with Gemini, with 222/235 manually selected field checks matching on the full-photo pass (46/47 MRP checks). Targeted mobile crop/review retests corrected the previously misread price and joined article/size fields; no extra leading 1 from the rupee symbol was observed. All 43 automated regression tests passed. Mobile layouts were checked at 360 × 800 and 390 × 844 with an isolated test inventory and live Gemini recognition; a physical phone camera and unseen labels still require shop-side validation. Private photos and QA reports are not included in Git.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Milo Assistant and automatic WhatsApp dispatch

The animated Milo assistant and server-side automation are included. See [AUTOMATION.md](AUTOMATION.md) for database migration, approved message templates, private environment configuration, scheduling, and verification. Automatic WhatsApp delivery is disabled by default until the official sender credentials are installed and tested. Local shop answers need no AI key; optional full conversational AI is available after configuration.

## Scanner calibration

The current scanner uses the box-sticker layouts and isolated printed digit features learned from the shop's label photos (including Paragon Princess/Cushion, B4U, Bata, Sindhe, Ortho Care, Indus Gold, Orose, Redwood and Walkline). OCR uses paper rectification, focused article/colour/size/price regions, barcode fallback and digit-shape matching. No original shop photographs are included in Git. This is a lightweight calibrated recognition layer, not a retrained general-purpose OCR neural network. Always review values before confirming, particularly when shelf photos crop a sticker, a model has no printed article number, or the QR/print is too small to read. Use Crop to return to the original photo, not just the cropped thumbnail. New label photographs can be added for future calibration.

## Shop sticker recognition calibration (28 December 2026)

The scanner uses local label OCR and barcode decoding. The calibration pack was
derived from the shop's 17 new box photographs. It contains 41 individual label
references, 145 separately checked field signatures, and 58 additional printed
digit examples. The images themselves are not committed. The pack covers
B4U, Paragon (ParaLite, Solea, Cushion), Zengo, Walkline, Ortho Care,
Redwood, Indus Gold, Walkaroo, Goodland, Gel-lite, Indus, Today and Florex.

- Fit one complete sticker inside the camera frame; on a shelf photograph
  select just the intended label in the crop picker.
- Frame signatures identify known labels; article, colour, size and MRP are
  only supplied by the calibration pack when their individual field signatures
  match closely. Changed/unknown fields go through OCR and editable review.
- General OCR now uses spatial heading/value matching plus brand-layout passes
  and printed-digit recognition. Factory addresses, dates, certificate numbers,
  centimetres and non-product codes are excluded.
- MRP stays separate from selling price and purchase cost. Nothing is added
  to stock until the user explicitly approves the batch.
- Cushion labels in the sample photos have a visible model, but no printed
  article number. Enter the correct shop article yourself instead of using
  a QR serial as an article.

Validation: 141/145 annotated field signatures matched after resizing the
calibration crops to 76%, reducing brightness and recompressing JPEG; four
were rejected rather than filled incorrectly. Twenty selected cropped labels
were tested through the browser scanner; an original B4U photo was also
tested through the stock-in upload and editable review. This measures
calibrated samples, not accuracy on every unseen sticker or physical camera.
Run regression tests with `node --test tests/stock.test.mjs`.
