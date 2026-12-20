# Syncora public site

Run `npm run build:web` in tally-web-dashboard. Use a preview deployment for route checks. Production requires explicit approval.

## Monthly Search Console review

Export the previous month's aggregate query report from Search Console. Filter trimmed queries to eight or more whitespace-separated words, positive impressions and zero clicks. Inspect the Pages tab for each query. Add a visible 40–60 word FAQ to the ranking page if the intent matches. Otherwise create a guide with a direct answer, descriptive headings, related links, breadcrumbs and FAQ schema. Check the generated sitemap and raw HTML on preview.

Keep exports private, redact names and account details, and delete the working export after review. Never commit query exports or send them to external AI services.

Run `node scripts/audit-public.mjs https://preview.example` with the actual deployment URL. Repeat against the baseline using the corresponding revision’s expected metadata. Inspect HTTP and www redirects independently at the domain edge.

## Login providers

Email and Google use the existing Supabase project. Enable VITE_APPLE_LOGIN only after configuring Apple in Supabase and registering its callback.

## WhatsApp sign-in on Preview

Use the [branch login](https://tallyonmob-git-codex-syncora-gui-629e6a-lyricslelocoms-projects.vercel.app/login) in a browser signed into the Vercel team. The production login at tallyonmob.com stays on the previous release until approval. After changing variables, build a fresh preview. If the WhatsApp button is missing, check the configuration endpoint below in the same browser.

1. Open the [AuthAction dashboard](https://manage.authaction.com/). In the tested tenant, open Connections → WhatsApp → Applications. Enable Syncora. Check the application name because it appears in the prepared message. Copy the tenant host and application ID from Quickstart. See [connection setup](https://docs.authaction.com/whatsapp-login/).
2. In Applications, select or create a Machine to Machine application. Authorize the AuthAction Management API for the WhatsApp flow. Use its client ID and secret, separate from the Syncora application ID. See [server setup](https://docs.authaction.com/whatsapp-login/02-backend/).
3. Open [Vercel environment variables](https://vercel.com/lyricslelocoms-projects/tallyonmob/settings/environment-variables). Choose **Preview** and scope the variables to **codex/syncora-guide-preview-ed6cfe1**. Add AUTHACTION_DOMAIN (tenant.region.authaction.com), AUTHACTION_APPLICATION_ID, AUTHACTION_CLIENT_ID and AUTHACTION_CLIENT_SECRET. Keep secrets in Vercel only.
4. Check the matching test project's [Supabase API keys](https://supabase.com/dashboard/projects). The dashboard needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. The server needs SUPABASE_SERVICE_ROLE_KEY for the same project. Keep the service role server-only. Use a dedicated preview project. Never paste credentials into tickets, commit them or put private keys in VITE variables.
5. Open [Deployments](https://vercel.com/lyricslelocoms-projects/tallyonmob/deployments), select the latest preview for this branch and choose Redeploy. Do not promote it. With Vercel access, [/api/whatsapp](https://tallyonmob-git-codex-syncora-gui-629e6a-lyricslelocoms-projects.vercel.app/api/whatsapp) should return `{"enabled":true}`. This checks configuration presence only.
6. Open [login](https://tallyonmob-git-codex-syncora-gui-629e6a-lyricslelocoms-projects.vercel.app/login) in your phone browser. Choose Continue with WhatsApp. If it does not open automatically, tap Open WhatsApp. Send the unchanged message yourself. Return to the same browser tab and wait for the dashboard. Never send codes received from someone else.
7. Sign out, reload and check Last used. Repeat with the same number and check that the same account opens. Also test cancellation, expiry, resend, network interruption, Google and email. Run `node --test scripts/whatsapp.test.mjs` for the mocked broker tests.

WhatsApp creates a distinct Supabase identity per AuthAction tenant and subject. It does not grant access to a pre-existing email account or match ledger phone numbers. Use the original login method for existing company data. The server issues a single-use Supabase token after a verified nonce exchange. No WhatsApp message is sent by the server. The browser integration requires a same-origin HTTPS deployment with cookies. Native Capacitor needs its own secure handoff.

## Mobile contact in Supabase

New email users can enter a mobile number when choosing Create account. All users can add, edit or remove it under [Settings → Profile](https://tallyonmob-git-codex-syncora-gui-629e6a-lyricslelocoms-projects.vercel.app/settings#profile) or [Select Company](https://tallyonmob-git-codex-syncora-gui-629e6a-lyricslelocoms-projects.vercel.app/select-company). Ten-digit Indian mobiles are saved with +91. Leave blank to skip.

In the matching [Supabase project](https://supabase.com/dashboard/projects), open Authentication → Users, choose the test user and inspect raw_user_meta_data.contact_mobile. The app writes Supabase Auth user metadata, so no migration is required. This is a self-reported contact number, separate from the verified authentication phone and the WhatsApp notification preference. Never use it to grant access, match accounts or send messages without consent.
