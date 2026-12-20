# Syncora public site

Run `npm run build:web` in tally-web-dashboard. Use a preview deployment for route checks. Production requires explicit approval.

## Monthly Search Console review

Export the previous month's aggregate query report from Search Console. Filter trimmed queries to eight or more whitespace-separated words, positive impressions and zero clicks. Inspect the Pages tab for each query. Add a visible 40–60 word FAQ to the ranking page if the intent matches. Otherwise create a guide with a direct answer, descriptive headings, related links, breadcrumbs and FAQ schema. Check the generated sitemap and raw HTML on preview.

Keep exports private, redact names and account details, and delete the working export after review. Never commit query exports or send them to external AI services.

Run `node scripts/audit-public.mjs https://preview.example` with the actual deployment URL. Repeat against the baseline using the corresponding revision’s expected metadata. Inspect HTTP and www redirects independently at the domain edge.
