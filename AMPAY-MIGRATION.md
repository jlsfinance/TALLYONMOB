# Syncora subscription checkout migration

## Boundaries

The React subscription page uses /api/v1/subscriptions via Vercel or the configured Express API. Both use the same server adapter. Keep the provider set to razorpay until the migration and staging rehearsal are complete. No provider credentials belong in VITE_ variables, browser storage, screenshots or support messages.

This covers one-time purchases and renewals. The separate Express party and portal Razorpay links, payment history and direct UPI QR flows are outside subscription activation. Inventory callers of /payments/create-link and /portal/payment-link before retiring Razorpay. Do not use merchant subscription credentials for customer collections. Confirm merchant onboarding, settlement and per-company ownership first.

## Staging

1. Use a dedicated staging project and a matching branch of the database with the existing subscription migrations, roles, plan data and a test admin. For Vercel Preview with Am Pay selected, set AMPAY_STAGING_PROJECT_REF and AMPAY_STAGING_SERVICE_ROLE_KEY on the server. The preview refuses the production reference, Live mode and the configured production service key. Point the preview frontend auth client at that same staging project using its public URL and anon key. Keep other production secrets out of Preview. Express and Vercel production retain their existing project pins. Test orders still use the existing quote and temporarily reserve coupon capacity.
2. Back up the database, verify constraints on payments.payment_method and payment_gateway accept ampay, and apply supabase/migrations/20261224000000_ampay_subscriptions.sql before enabling the provider. This adds provider binding, an outcome column, an RLS-protected delivery ledger and one service-role RPC. Existing linked orders remain Razorpay orders.
3. Deploy the code first with Razorpay selected. Set the following only on the server that handles checkout. Empty values are placeholders. Use an exact HTTPS origin with no path or trailing slash for origin variables. Leave both redirect variables unset if not allowlisted.

```dotenv
SUBSCRIPTION_PROVIDER=ampay
AMPAY_MODE=test
AMPAY_LIVE_ENABLED=false
AMPAY_TEST_API_KEY=
AMPAY_TEST_WEBHOOK_SECRET=
AMPAY_TEST_CHECKOUT_ORIGIN=
AMPAY_TEST_REDIRECT_ORIGIN=
AMPAY_TEST_REDIRECT_URL=
```

4. In Am Pay Test, enter the HTTPS staging host followed by /api/v1/subscriptions/ampay-webhook-test. Register payment.succeeded, payment.failed, payment.cancelled and payment.expired. Save the matching whsec_ secret in the server secret store. Configure the exact return origin in Test's allowlist. Use the staging website URL ending in /subscription/payment-result as REDIRECT_URL. Syncora appends the order UUID as checkout. Never construct paymentUrl or copy the documentation's example domain. Verify that the hosted checkout origin is the one issued for the merchant.
5. Sign in with an active admin. Create a fresh order per outcome. In Test checkout choose a simulated UPI app and approve, decline or simulate timeout. Expect paid, failed and expired respectively. Test outcomes are final. Confirm a paid test displays the simulation notice and no real license, payment or coupon redemption. Use signed fixtures for cancellation and live late success. If redirects are disabled, return to Subscription and select Check your recent payment.
6. Validate the original bytes reach the handler on the deployed host. No JSON parsing, transformations, login challenge or redirects on the webhook path. Verify 2xx within eight seconds. A 5.5-second RPC timeout leaves room for transport but does not guarantee that deadline. Monitor cold starts, latency and rejected deliveries.

## Verification and recovery

The order RPC binds the verified account, plan and coupon to an integer paise amount. The order UUID is both reference and Idempotency-Key. The server validates HTTPS destination, mode, source, reference, currency and amount before returning the hosted URL. Keep redirect settings stable for retries. Reuse an uncertain order ID. If payment creation succeeded but storing the ID failed, retry that same request before replaying the webhook.

A signed webhook is the only Am Pay confirmation path. The authenticated checkout status endpoint returns the stored outcome scoped to the user. No redirect query or unverified GET schema can grant access. HMAC uses the full secret and exact bytes. The clock window is ±300 seconds. Only committed delivery and fulfillment are acknowledged. Multiple workers serialize on the order and user. Only one live paid transaction grants a license. A later success can supersede a failure, cancellation or expiry. Test successes never fulfill. Inspect ampay_status rather than the legacy status alone for non-paid outcomes.

Monitor the delivery log and compare order ID, transaction ID, mode and amount. Attempts are at 0, 10s, 40s, 2m40s, 12m40s, 42m40s, 2h42m40s and 8h42m40s. After correcting errors, replay failed deliveries. Confirm retries use fresh signature timestamps. Review restricted accounts, coupon reservations that expired before late payment, and separate replacement orders that were also paid. Deliver the entitlement or arrange a verified refund. Do not mark an order paid manually based on the redirect. There is no automatic refund or chargeback handling.

## Local checks

Run from tally-web-dashboard with Node 22+ and the existing dependencies.

```sh
node --test tests/ampay.test.mjs tests/subscription-api.test.mjs tests/subscription-page.test.mjs tests/subscription-results.test.mjs
npm run typecheck
```

For the SQL test install @electric-sql/pglite@0.6.4 in an isolated directory, set the environment variable AMPAY_TEST_MODULES to that directory, then run node --test tests/ampay-postgres.integration.mjs. It uses temporary PostgreSQL tables and stub auth/license helpers. It does not prove hosted permissions or production schema compatibility. In tally-sync-backend run npm test -- --runInBand src/routes/subscriptionRoutes.test.js src/services/subscriptionPayments.test.js.

## Live prerequisites and rollback

- Confirm the full signed webhook payload for each outcome, especially transaction fields and cancelled spelling. Confirm mode-specific hosted origins, amount bounds, idempotency retention and retry response shape, signature rotation and replay timestamps, and refund/dispute procedures. GET /payment/{id} is deliberately unused until its response and paid-state rules are verified.
- Verify pending order lifespan against provider link expiry. Confirm coupon caps, duplicate purchase handling and reconciliation policy for old links. Review payment-provider disclosures in legalContent.tsx before switching. Confirm checkout eligibility for each distribution channel.
- Configure a separate Live webhook at https://tallyonmob.com/api/v1/subscriptions/ampay-webhook-live if that host serves the production API. Use AMPAY_LIVE_API_KEY, AMPAY_LIVE_WEBHOOK_SECRET, AMPAY_LIVE_CHECKOUT_ORIGIN and optional AMPAY_LIVE_REDIRECT_ORIGIN and AMPAY_LIVE_REDIRECT_URL. Allowlist the exact Live website origin separately. Confirm the correct merchant key in the dashboard before creating any transaction.
- After staging sign-off and explicit authorization set SUBSCRIPTION_PROVIDER=ampay, AMPAY_MODE=live and AMPAY_LIVE_ENABLED=true. Redeploy. Monitor a controlled authorized payment from order through delivery, license expiry, receipt and settlement. Keep legacy keys and endpoints for outstanding checkouts.
- To roll back new checkouts set SUBSCRIPTION_PROVIDER=razorpay and AMPAY_LIVE_ENABLED=false with the correct existing Razorpay environment, then redeploy. Keep this dual-provider code, the schema and both webhook endpoints. Verify outstanding Am Pay orders still receive signed events and reconcile any missing deliveries. Do not drop the delivery ledger or reset paid orders.
