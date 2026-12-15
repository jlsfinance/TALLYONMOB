# Syncora website preview checks • 15 December 2026

## Before release

Run `npm run build:web`, followed by `node --test tests/*.test.mjs`. The SEO and contextual link tests inspect the generated pages and the sitemap. The video tests check the public recording, chapter offsets, and the on-demand player. The demo uses the [Syncora Hindi recording](https://www.youtube.com/watch?v=5AW6SpQydYE). The minute preview starts at 71 seconds and ends at 131 seconds.

## Live baseline

[OpenSEO audit](https://app.openseo.so/p/33c8988e-c066-473e-9e6c-9e719be53b4c/audit?auditId=57ac637e-88b1-4f57-8688-27b0b9672410) reached the account limit of 50 live pages. Lighthouse ran on 10 URLs on desktop and mobile. Every sampled run returned SEO 100. These are lab results for production before release. INP was unavailable. Rerun on the same URLs after release and check real visits separately.

| Mobile path | Performance | LCP in seconds | CLS |
| --- | ---: | ---: | ---: |
| / | 99 | 1.18 | 0.000 |
| /about | 64 | 5.61 | 0.139 |
| /account-deletion | 77 | 3.51 | 0.149 |
| /contact | 66 | 4.99 | 0.139 |
| /for-accountants | 98 | 1.93 | 0.000 |
| /guides/tally-erp-9-on-mobile | 98 | 1.88 | 0.032 |
| /guides/tallyprime-setup | 97 | 1.92 | 0.074 |
| /pricing | 58 | 4.21 | 0.468 |
| /privacy | 52 | 5.78 | 0.334 |
| /product-overview | 98 | 1.90 | 0.008 |

Check pricing first because visitors choose plans there. Compare the initial HTML with the signed-in view, watch for layout shifts as plan availability arrives and verify trial and checkout actions. Keep the authenticated checkout and contact form interactive. The preview serves About and Privacy as static HTML and removes remote font links from public entry templates. The app shell retains its fonts.

## Search and leads

The Search Console domain property returned no page/query rows for 15 November through 12 December and no page rows for 12–15 December. Check again once there is data. A missing row does not establish zero visits or a ranking loss.

OpenSEO's India English keyword sample associated “Tally on mobile” and “Tally mobile app” with Biz Analyst and “GST invoice format tally” with LiveKeeping. Target the first two through the homepage and product overview, and check the existing invoice generator against the third. The sample for CredFlow did not show a strong non-brand match for these phrases. No ranking positions are assumed. Use the same exercise in each demo, recording a partial receipt and checking the remaining balance. Compare [LiveKeeping](https://www.livekeeping.com/), [Biz Analyst](https://bizanalyst.in/) and [CredFlow](https://credflow.in/) with their current vendor pages.

With analytics consent, check these events on the production domain.

| Event | Meaning |
| --- | --- |
| video_demo_click | A visitor selected the recording or a chapter. Playback duration is unknown. |
| demo_open | Standalone sample company opened |
| trial_cta_click | Registration link selected |
| sign_up | Email signup verified |
| connector_download_click | Download link selected. Installation is unknown. |
| whatsapp_inquiry_click | Visitor opened WhatsApp. A confirmed booking needs a reply. |
| paid_subscription | The same browser returned from a live checkout and the authenticated status endpoint confirmed payment. No price, checkout ID or company data is included. |

OpenSEO showed Search Console connected, Analytics disconnected. Check the GA4 stream and key events in the property after release. Use the authenticated order system for actual revenue. Browser events can be missing when consent is declined or the user does not return.

## Partner outreach drafts

- **For an accountant** — Would you like a short walkthrough of how your clients can check an outstanding balance before a collection call? Here is the [party ledger chapter](https://www.youtube.com/watch?v=5AW6SpQydYE&t=275s). You can try the [sample ledger](https://tallyonmob.com/live-demo?view=ledger) without customer data.
- **For a distributor** — Would your customers find a Hindi walkthrough of mobile sales and stock reports helpful? Here is the [reports chapter](https://www.youtube.com/watch?v=5AW6SpQydYE&t=401s). If your training team finds it useful, you are welcome to reference it in your setup guide.

Confirm the recipient list and terms before outreach. Obtain approval for the words and attribution of each customer story. Keep contact details and permission records private.
