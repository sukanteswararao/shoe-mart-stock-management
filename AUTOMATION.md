# Milo: Shoe Mart WhatsApp automation

## What is included

- **Milo** is the animated puppy across the shop pages (hidden during active camera/sticker/modal operations). Tap to chat with your live stock and sales records. Ask for a specific brand/article/size, low stock, today's revenue, weekly best sellers or gross profit. It runs on-device and only reads records. For additional AI advice, optional OpenAI Responses API integration is in /api/assistant (private access code; no stock writes or outbound messaging privileges).
- **Stock events**: a PostgreSQL trigger calculates available = received minus sold for each printed size and all sizes of the product. Changes to 3, 2 or 1 remaining while stock is falling enqueue alerts. Repeated saves of the same quantities do not alert. Restocks reset the state, so a new fall can alert again. Newly received products and increases do not create drop alerts. A short 30-second delay and state recheck avoid messages about rolled-back or superseded counts. Very rapid movements may coalesce into the latest count. A drop to zero is shown in the assistant, but is not part of the requested 1–3 alert rule.
- **Nightly report**: one report each night at 10:00 PM India Standard Time. The business-day period is yesterday 10 PM (inclusive) to today 10 PM (exclusive); even late-night sales appear in the next report. Dates are explicit in each message. Revenue, distinct bill IDs, pairs, and all sold product/model/size/quantity combinations are included. Long item lists are divided into numbered messages. Existing older sale rows lacked bill IDs, so those are counted individually and marked as legacy.
- **Delivery**: correct, durable jobs live on the server, not in a browser or a timer on your phone. A Supabase Cron/pg_net job calls the authorized Next.js endpoint every minute. The database observes every committed stock change immediately; actual WhatsApp dispatch is normally within about 1–2 minutes, subject to queue/provider delays. No extra persistent backend or AI subscription is required for scheduled reports and low-stock alerts. Meta usage charges and API approval may apply.
- **Privacy/reliability**: API secrets are server-only. The automation schema is protected by RLS and revoked public access; the worker requires a strong private bearer token. Claims use row locking and unique keys. A successful API response records Meta's acceptance ID, not verified delivery. Rate-limit responses retry with backoff; rejected/uncertain deliveries remain visible for review, never blindly resend after an ambiguous timeout.

## Architecture

Existing app -> Supabase products/sales -> database trigger + durable outbox -> Supabase Cron (one-minute HTTP call) -> protected Next.js endpoint -> Meta WhatsApp Business Cloud API -> saved report phone.

The existing manual WhatsApp report flow, stock routes, OCR and photos remain unchanged.

## Activate safely (one-time setup)

The new files are ready to deploy but sending remains off until you configure the following. The existing saved phone number is a recipient, NOT a WhatsApp sender credential. No real messages are sent during local development/tests.

1. **Database:** back up your project if desired. In your existing Supabase project's SQL Editor, run the contents of `supabase-automation.sql`. This is additive: it creates sm_alert_state and sm_automation_jobs, a trigger and a claim function, adds nullable sales.order_id and an index. It does not reset inventory or historical bills. New Confirm Sale batches share one generated order ID; legacy app setups still save without the migration. Do not run a destructive schema reset.
2. **Meta WhatsApp Business:** follow https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/ to register a WhatsApp Business API sender and get a sender phone number ID and properly scoped, long-lived access token. Use a sender able to send to the existing saved owner recipient, with the owner's consent; if the recipient is also the sender, supply a separate registered sending number. Request approved message templates for business-initiated scheduled messages; confirm category/eligibility in WhatsApp Manager. This cannot be enabled through ordinary wa.me links or WhatsApp Web scraping.
3. Create these three **English (en_US), positional body-parameter** message templates in WhatsApp Manager, with sample values for approval. Use the names below exactly (or override env variables). Do not add or reorder parameters without updating the worker.

| Name | Body text |
| --- | --- |
| shoe_mart_nightly | Shoe Mart daily sales report for {{1}}. Revenue: {{2}}. Total orders: {{3}}. Pairs sold: {{4}}. Item detail messages: {{5}}. |
| shoe_mart_sales_items | Shoe Mart sales items for {{1}}, part {{2}}. Items: {{3}}. End of part. |
| shoe_mart_low_stock | Shoe Mart low stock alert: {{1}}. Article/model: {{2}}. Colour: {{3}}. Stock level: {{4}}. Remaining: {{5}} pair(s). |

If Meta requires a different category or template wording, follow Meta's approval flow while preserving the positional parameter mapping. Report details are condensed into short, numbered pages so no template parameter contains a newline or exceeds the normal message body budget.

4. **Server environment:** use your host's private environment settings. Copy the keys from automation.env.example (do not upload or commit real values). Keep the existing NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.

| Variable | Value |
| --- | --- |
| NEXT_PUBLIC_REPORT_PHONE | Existing owner report number; keep it. |
| WHATSAPP_REPORT_PHONE | Optional private override for automatic reports; international digits incl. India 91. Browser-local manual recipient edits do not update the server. |
| SUPABASE_SERVICE_ROLE_KEY | Existing project's server service-role secret (never browser/public environment). |
| CRON_SECRET | Strong random secret, 32+ characters. |
| WHATSAPP_ACCESS_TOKEN | Private Meta sender access token. |
| WHATSAPP_PHONE_NUMBER_ID | Meta sender's numerical phone-number ID. |
| WHATSAPP_GRAPH_VERSION | A currently supported Graph API version shown by Meta; example v27.0. |
| WHATSAPP_TEMPLATE_LANGUAGE | en_US. |
| WHATSAPP_TEMPLATE_DAILY / ITEMS / LOW | Optional overrides for the three approved templates. |
| AUTOMATION_START_DATE | First closing report date, YYYY-MM-DD in IST, e.g. the day you activate. |
| AUTOMATION_ENABLED | Keep false until ready; set true once you have approved setup. |

5. **Deploy** to your current HTTPS host (e.g., Vercel). This is a Next.js App Router server deployment, NOT a static export. Ensure its function timeout supports at least 60 seconds. Keep WhatsApp credentials and service-role key secret.
6. **Cron:** enable pg_cron and pg_net in your Supabase project. In the Vault, add shoe_mart_automation_url with your deployed HTTPS /api/automation/run URL and shoe_mart_cron_secret with exactly the same CRON_SECRET. Run supabase-automation-cron.sql. Per-minute scheduling means no dependency on a premium Vercel per-minute cron plan. The worker computes the latest 22:00 IST cutoff (16:30 UTC), catches up missing report dates and deduplicates by date. If using a separate external scheduler, use POST or GET with Authorization: Bearer <secret> every minute instead. Only use one scheduler.
7. Verify /api/automation/status reports configured, and run one authenticated request to /api/automation/run once you're ready (it may send actual queued messages). Check the status and provider ID of jobs in Supabase Table Editor. Confirm a real delivery on your phone. Do not create a fake live sale to test it; use a staging project or make a normal legitimate stock movement. Meta API acceptance does not prove WhatsApp delivery.
8. Pause by setting AUTOMATION_ENABLED=false and redeploying, then optionally unschedule via `select cron.unschedule('shoe-mart-whatsapp-worker');`. Jobs remain in the queue. To review incidents, use `select kind,status,count(*) from public.sm_automation_jobs group by kind,status;`. Only after checking that a failed/uncertain message was not received, an administrator can set its status back to retry and available_at to now; latest stock is checked again. Do not bulk retry uncertain messages. Old queued low-stock jobs are superseded if their exact count is no longer current.

## Optional cloud AI chat

Local exact answers already operate with zero token costs. To enable the more conversational assistant, create an OpenAI API project/key with budget limits and model access. Set OPENAI_API_KEY, SHOP_AI_MODEL (use a model available to your API project), and a strong generated SHOP_AI_ACCESS_CODE of at least 24 characters, in private server environment. Redeploy. In Milo → gear → Cloud AI chat, enter that private code and turn on cloud AI. Selected shop summary text and recent chat turns go to OpenAI only while opted in. Avoid customer secrets or personal data in chat. Responses are read-only, may suggest actions but cannot execute inventory writes, create payments or send messages. Exact local calculations are the fallback if the AI endpoint is unavailable. Use HTTPS, limit API project spend, and secure the existing POS with shop authentication before making it accessible to other users.

## Tests

  node --test tests/stock.test.mjs
  npm run build

Local tests cover IST midnight and 22:00 boundary, legacy and grouped orders, exact size availability, report pagination and brand/article matching. After applying the migration in staging, run supabase-automation-test.sql to verify actual trigger transitions, same-count deduplication, restocking, and deletion using temporary test data and rollback. Production SQL installation and Meta acceptance still need the project administrator's credentials and a real delivery test. Never expose the service-role key, Meta token, access code, or cron secret in Git.

## Official setup references

- https://supabase.com/docs/guides/cron
- https://supabase.com/docs/guides/database/extensions/pg_net
- https://supabase.com/docs/guides/functions/schedule-functions
- https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/
- https://platform.openai.com/docs/
