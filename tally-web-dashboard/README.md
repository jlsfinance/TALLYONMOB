# Syncora public site

Run `npm run build:web` in tally-web-dashboard. Use a preview deployment for route checks. Production requires explicit approval.

## Monthly Search Console review

Export the previous month's aggregate query report from Search Console. Filter trimmed queries to eight or more whitespace-separated words, positive impressions and zero clicks. Inspect the Pages tab for each query. Add a visible 40–60 word FAQ to the ranking page if the intent matches. Otherwise create a guide with a direct answer, descriptive headings, related links, breadcrumbs and FAQ schema. Check the generated sitemap and raw HTML on preview.

Keep exports private, redact names and account details, and delete the working export after review. Never commit query exports or send them to external AI services.

Run `node scripts/audit-public.mjs https://preview.example` with the actual deployment URL. Repeat against the baseline using the corresponding revision’s expected metadata. Inspect HTTP and www redirects independently at the domain edge.

## Login providers

Email and Google use the existing Supabase project. Set VITE_APPLE_LOGIN=true only after enabling Apple in Supabase and registering the callback. Leave VITE_WHATSAPP_LOGIN unset until the tested AuthAction backend is connected. The UI adapter expects same-origin POST /api/auth/whatsapp/start returning a wa.me URL (url) and ISO expiry (expiresAt), and POST /api/auth/whatsapp/status returning pending or verified status with a one-use Supabase magic-link tokenHash. The server must bind the request to the initiating browser, enforce expiry and rate limits, and verify provider evidence before issuing a session. Never expose provider secrets through Vite. These endpoints are pending integration.

Use test accounts on preview for email, password reset, OTP, two-factor, new registration, returning OAuth and cancelled OAuth. Check wrong credentials, offline submission, resend, expiration, successful redirect, last method after reload, 200% zoom and keyboard traversal.
