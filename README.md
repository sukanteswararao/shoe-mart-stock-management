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
