import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { siteOrigin, searchPages, socialImage, organizationNode } from '../src/config/searchPages.mjs';

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const digest = text => createHash('sha256').update(text).digest('hex');
export const escapeHtml = text => text.replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const validText = (text, max) => typeof text === 'string' && text.trim().length > 0 && text.length <= max;

export function formatArticleTitle(title) {
    const clean = String(title || '').trim();
    if (!clean) return 'Syncora';
    const hasBrand = /\bsyncora\b/i.test(clean);
    const withSuffix = hasBrand ? clean : `${clean} | Syncora`;
    if (withSuffix.length <= 60) return withSuffix;
    if (clean.length <= 60) return clean;
    const sliced = clean.slice(0, 59);
    const lastSpace = sliced.lastIndexOf(' ');
    return (lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced).replace(/[,:;|-]+$/, '').trim() + '…';
}

export function readArticle(text, slug) {
    const article = JSON.parse(text);
    if (!slugPattern.test(slug) || article?.slug !== slug
        || !validText(article.title, 90) || !validText(article.description, 170)
        || (article.dateModified !== undefined && (typeof article.dateModified !== 'string'
            || !/^\d{4}-\d{2}-\d{2}$/.test(article.dateModified)
            || !Number.isFinite(Date.parse(article.dateModified))
            || new Date(article.dateModified).toISOString().slice(0, 10) !== article.dateModified))
        || !Array.isArray(article.sections) || article.sections.length < 2 || article.sections.length > 12
        || article.sections.some(section => !section || !validText(section.heading, 110) || !validText(section.body, 3000))
        || !Array.isArray(article.relatedPaths) || article.relatedPaths.length === 0
        || article.relatedPaths.some(path => !Object.hasOwn(searchPages, path))) {
        throw new Error('Invalid article format or unrecognized related page for ' + slug);
    }
    return article;
}

export async function loadApprovedArticles() {
    const directory = resolve('content/seo/approved');
    const files = await readdir(directory).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    return Promise.all(files.filter(file => file.endsWith('.json')).sort().map(async file => {
        const raw = await readFile(resolve(directory, file), 'utf8');
        const release = JSON.parse(raw);
        if (typeof release.content !== 'string' || digest(release.content) !== release.sha256) {
            throw new Error('Approved article needs a new review: ' + file);
        }
        return readArticle(release.content, file.slice(0, -5));
    }));
}

export async function approveArticle(slug, revision) {
    if (!slugPattern.test(slug) || !/^[a-f0-9]{64}$/.test(revision ?? '')) {
        throw new Error('Supply the article slug and the SHA-256 from the review command.');
    }
    const content = await readFile(resolve('content/seo/drafts', slug + '.json'), 'utf8');
    readArticle(content, slug);
    if (digest(content) !== revision) throw new Error('Draft changed after review. Review the current revision.');
    await writeApprovedArticle(slug, { sha256: revision, content });
}

export async function writeApprovedArticle(slug, release) {
    if (!slugPattern.test(slug) || digest(release.content) !== release.sha256) throw new Error('Invalid release snapshot');
    const directory = resolve('content/seo/approved');
    await mkdir(directory, { recursive: true });
    const pending = resolve(directory, randomUUID() + '.tmp');
    try {
        await writeFile(pending, JSON.stringify(release, null, 2) + '\n');
        await rename(pending, resolve(directory, slug + '.json'));
    } finally {
        await rm(pending, { force: true });
    }
}

function buildResourceSchema({ path, canonical, title, description, isArticle, category, dateModified }) {
    const org = organizationNode;
    const breadcrumbItems = isArticle
        ? [['Home', '/'], ['Resources', '/resources'], [title, path]]
        : [['Home', '/'], [title, path]];
    const graph = [
        org,
        {
            '@type': 'BreadcrumbList',
            '@id': canonical + '#breadcrumb',
            itemListElement: breadcrumbItems.map(([name, itemPath], index) => ({
                '@type': 'ListItem',
                position: index + 1,
                name,
                item: new URL(itemPath, siteOrigin).href,
            })),
        },
        isArticle
            ? {
                '@type': 'Article',
                '@id': canonical + '#article',
                headline: title,
                dateModified,
                url: canonical,
                image: socialImage,
                inLanguage: 'en-IN',
                description,
                articleSection: category || 'TallyPrime Guides',
                mainEntityOfPage: canonical,
                author: { '@id': siteOrigin + '/#organization' },
                publisher: { '@id': siteOrigin + '/#organization' },
            }
            : {
                '@type': 'CollectionPage',
                '@id': canonical + '#collection',
                name: title,
                description,
                url: canonical,
                publisher: { '@id': siteOrigin + '/#organization' },
            },
    ];
    return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c');
}

function articleShell({ path, title, description, body, isArticle = false, category = '', dateModified }) {
    const canonical = siteOrigin + path;
    const seoTitle = formatArticleTitle(title);
    const schemaJson = buildResourceSchema({ path, canonical, title, description, isArticle, category, dateModified });
    return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>' + escapeHtml(seoTitle) + '</title>' +
        '<meta name="description" content="' + escapeHtml(description) + '">' +
        '<meta name="robots" content="index, follow, max-image-preview:large"><link rel="canonical" href="' + canonical + '">' +
        '<meta property="og:type" content="' + (isArticle ? 'article' : 'website') + '">' +
        '<meta property="og:site_name" content="Syncora"><meta property="og:locale" content="en_IN">' +
        '<meta property="og:title" content="' + escapeHtml(seoTitle) + '">' +
        '<meta property="og:description" content="' + escapeHtml(description) + '">' +
        '<meta property="og:url" content="' + canonical + '">' +
        '<meta property="og:image" content="' + siteOrigin + '/syncora-social.png">' +
        '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' +
        '<meta property="og:image:alt" content="Syncora — Tally on mobile and web">' +
        '<meta name="twitter:card" content="summary_large_image">' +
        '<meta name="twitter:title" content="' + escapeHtml(seoTitle) + '">' +
        '<meta name="twitter:description" content="' + escapeHtml(description) + '">' +
        '<meta name="twitter:image" content="' + siteOrigin + '/syncora-social.png">' +
        '<link rel="icon" type="image/svg+xml" href="/app_icon.svg">' +
        '<link rel="icon" href="/favicon.ico" sizes="any">' +
        '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">' +
        '<script id="public-search-schema" type="application/ld+json">' + schemaJson + '</script><style>' +
        ':root{color-scheme:light;font:100%/1.65 system-ui,sans-serif;background:#f4f8fb;color:#132d3b}' +
        'body{margin:0}header{background:#fff;border-bottom:1px solid #d6e4ec}nav,main,footer{max-width:760px;margin:auto;padding:1rem 1.25rem}' +
        'nav{display:flex;align-items:center;gap:1rem 1.25rem;flex-wrap:wrap}a{color:#075c78;text-underline-offset:.2em}.brand-link{display:inline-flex;align-items:center;gap:.55rem;text-decoration:none;margin-right:auto}.nav-cta{background:#075c78;color:#fff;padding:.35rem .85rem;border-radius:999px;text-decoration:none;font-weight:600;font-size:.92rem}main{padding-block:2.25rem 3rem}' +
        'figure{margin:1.5rem 0}figcaption{font-size:.95rem;color:#304b59}h1{font-size:clamp(1.9rem,6vw,3rem);line-height:1.1;letter-spacing:-.03em;margin:.5rem 0 1rem}' +
        'h2{line-height:1.25;margin:1.75rem 0 .5rem}p,li{overflow-wrap:anywhere}li+li{margin-top:.65rem}.intro{font-size:1.12rem;color:#304b59}.topics ul{list-style:none;display:flex;flex-wrap:wrap;gap:.6rem;padding:0}.topics li{margin:0}.topics a{display:block;background:#e1eff6;border-radius:2rem;padding:.35rem .8rem}h2[id]{scroll-margin-top:1rem}' +
        '.cta-box{margin-top:2.25rem;padding:1.25rem 1.4rem;border-radius:14px;background:#fff;border:1px solid #cfe0ea}.cta-actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:.85rem}.cta-actions a{display:inline-block;padding:.5rem .95rem;border-radius:10px;text-decoration:none;font-weight:600}.cta-primary{background:#075c78;color:#fff}.cta-secondary{background:#e1eff6;color:#075c78}' +
        'footer{border-top:1px solid #d6e4ec;color:#466271;font-size:.92rem;display:flex;flex-wrap:wrap;gap:.75rem 1.25rem}' +
        '</style></head><body><header><nav aria-label="Resource navigation"><a href="/" class="brand-link" aria-label="Syncora home"><img src="/app_icon.svg" alt="" width="26" height="26" style="border-radius:7px"><img src="/syncora-wordmark.svg" alt="Syncora" width="71" height="17"></a><a href="/resources">Resources</a><a href="/guides/tallyprime-setup">Setup</a><a href="/pricing">Pricing</a><a href="/vs/livekeeping">Compare</a><a href="/support">Support</a><a href="/login" class="nav-cta">Start free trial</a></nav></header>' +
        '<main><h1>' + escapeHtml(title) + '</h1><p class="intro">' + escapeHtml(description) + '</p>' +
        (isArticle ? '<p>By <a href="/about">Syncora</a>' +
            (dateModified ? ' · Updated <time datetime="' + dateModified + '">' + dateModified + '</time>' : '') +
            ' · <a href="/about#guide-sources">Sources and corrections</a></p>' : '') +
        body +
        '<section class="cta-box" aria-label="Try Syncora"><h2>Try Syncora free for 90 days</h2><p>Connect TallyPrime or Tally.ERP 9 to review vouchers, party ledgers and financial reports, and share invoice PDFs via WhatsApp on mobile and web.</p><div class="cta-actions"><a class="cta-primary" href="/login">Start 90-day free trial</a><a class="cta-secondary" href="/#try">Try the sample company</a><a class="cta-secondary" href="/api/connector-download">Download Windows Connector</a><a class="cta-secondary" href="/pricing">See plans (₹159/mo)</a></div></section>' +
        '</main><footer><a href="/">Home</a><a href="/product-overview">Product overview</a><a href="/guides/tally-whatsapp-automation">WhatsApp automation</a><a href="/guides/tally-reports-on-mobile">Tally reports on mobile</a><a href="/vs/livekeeping">Syncora vs LiveKeeping</a><a href="/vs/bizanalyst">Syncora vs Biz Analyst</a><a href="/for-accountants">For CAs</a><a href="/about">About Syncora</a><a href="/trust-center">Trust center</a></footer></body></html>';
}

// Keep approved source articles intact. These labels apply to published pages only.
const articleSnippets = {
    "livekeeping-vs-biz-analyst-vs-syncora": [
        "LiveKeeping vs Biz Analyst vs Syncora for Tally on Mobile",
        "Compare Tally mobile apps for checking party balances, sending ledger PDFs, syncing multiple companies and estimating your subscription cost."
    ],
    "review-customer-dues-after-sync": [
        "How to Check a Tally Receipt Before Calling a Customer",
        "Check the customer ledger, receipt date and latest sync before following up on an overdue Tally invoice. Avoid asking for a payment already recorded."
    ],
    "same-tally-voucher-number-different-entries": [
        "Why Two Tally Vouchers Can Have the Same Number",
        "Find the right voucher when a Tally number repeats. Compare the company, voucher type, financial year, date and amount before reporting a duplicate."
    ],
    "syncora-dashboard-stale-data-check": [
        "Why Your Syncora Dashboard Shows Old Tally Data",
        "Check the last completed sync, selected company and reporting period when your Tally dashboard on mobile shows an older sales or stock figure."
    ],
    "tally-review-handoff-checklist": [
        "Tally Review Checklist for Bookkeepers and Accountants",
        "Hand off a Tally review with the company name, reporting period, last sync time and voucher references so the next reviewer can reproduce your figures."
    ],
    "tally-customer-supplier-ledger-lookup": [
        "How to Find a Customer or Supplier Ledger in Tally",
        "Find the right party ledger in Tally when names look alike. Check the company, opening balance and a known transaction before sharing a statement."
    ],
    "customer-ledger-month-end-checklist": [
        "Tally Customer Ledger: Month-End Checklist",
        "Review your Tally customer ledger before sending the monthly PDF. Check opening and closing balances, invoices, receipts and the statement period."
    ],
    "tally-ledger-pdf-date-range": [
        "How to Set the Date Range for a Tally Ledger PDF",
        "Choose dates for a monthly Tally ledger PDF, custom statement or invoice follow-up. Check the opening balance and last entry before sharing the file."
    ],
    "check-customer-ledger-pdf-before-sending": [
        "Tally Ledger PDF: Checks Before Sending to a Party",
        "Check the customer name, reporting period, balances and recipient before you share a Tally ledger PDF. Verify the downloaded file matches the statement."
    ],
    "compare-tally-ledger-opening-closing-balance": [
        "Tally Ledger Opening and Closing Balances Explained",
        "Check your Tally ledger balance using opening balance, debits and credits. See how statement dates change the closing figure and trace a mismatch."
    ],
    "compare-voucher-and-party-ledger": [
        "How to Match a Tally Voucher to a Party Ledger",
        "Compare a Tally voucher with its party ledger entry. Verify the company, transaction date and party to identify the correct entry when references look similar."
    ],
    "tally-credit-note-ledger-check": [
        "How to Find a Credit Note in a Tally Ledger",
        "Locate a credit note in a Tally customer ledger by voucher type and date. Match it to the original entry before checking the customer statement."
    ]
};

// Group tasks that a reader is likely to perform together, regardless of publication order.
const readingLists = [
    ['tallyprime-company-selection-checklist', 'syncora-company-missing', 'multi-company-tally-review-checklist', 'first-tallyprime-sync-verification'],
    ['syncora-connector-run-checklist', 'enable-tally-odbc-port-9000', 'tally-memory-access-violation-fix', 'syncora-connector-version-support', 'tally-replace-windows-connector-pc'],
    ['check-tally-voucher-after-sync', 'check-sync-after-tally-voucher-edit', 'same-tally-voucher-number-different-entries', 'syncora-support-missing-voucher-report'],
    ['tally-financial-year-voucher-filter', 'verify-tally-day-book-totals', 'check-tally-reports-before-month-end-review', 'tally-sync-as-of-time-accounting-report'],
    ['syncora-dashboard-stale-data-check', 'tally-sync-running-vs-completed', 'check-syncora-stock-on-phone', 'track-stock-item-name-matches'],
    ['tally-customer-supplier-ledger-lookup', 'compare-voucher-and-party-ledger', 'tally-credit-note-ledger-check', 'review-customer-dues-after-sync'],
    ['check-customer-ledger-pdf-before-sending', 'tally-ledger-pdf-date-range', 'compare-tally-ledger-opening-closing-balance', 'customer-ledger-month-end-checklist'],
    ['livekeeping-vs-biz-analyst-vs-syncora', 'tallyprime-android-web-workflow', 'syncora-accountant-client-review', 'tally-review-handoff-checklist'],
];

function relatedReading(article, published) {
    const list = readingLists.find(group => group.includes(article.slug)) ?? [];
    const peers = list.map(slug => published.get(slug)).filter(item => item && item !== article);
    if (peers.length < 2) {
        for (const item of published.values()) {
            if (item !== article && item.category === article.category && !peers.includes(item)) peers.push(item);
            if (peers.length >= 2) break;
        }
    }
    return peers.map(item => '<li><a href="/resources/' + item.slug + '">' + escapeHtml(item.title) + '</a></li>').join('');
}

function productLinks(slug) {
    if (slug === 'tally-customer-supplier-ledger-lookup') {
        return '<section><h2>What if the party appears in Parties but is missing during voucher entry?</h2>' +
            '<p>Check the selected company and last sync in Syncora. Open the party field in a receipt or payment and try All ledgers. A customer can sit inside a local group such as North Route under Sundry Debtors. Confirm the full group path in Tally before creating another ledger.</p>' +
            '<p>For example, if invoice 104 for INR 8,400 belongs to Sunrise Traders, check the invoice date and amount against the ledger. A receipt for INR 8,400 from Sunrise Trading is a different transaction even though the amount matches.</p>' +
            '<p>Use <a href="/">Tally on mobile</a> to <a href="/guides/tally-ledger-on-mobile">check the statement balance</a>, then <a href="/resources/tally-ledger-pdf-date-range">choose the PDF dates</a>. See the <a href="/product-overview">Syncora app features</a> for other voucher workflows.</p></section>';
    }
    if (slug.includes('stock')) {
        return '<p>Before accepting an order, <a href="/guides/tally-stock-on-mobile">check stock quantities and units</a> using <a href="/">Tally on mobile</a>. See the <a href="/product-overview">Syncora feature overview</a>.</p>';
    }
    if (slug.includes('dues') || slug.includes('credit-note')) {
        return '<p>Use <a href="/">Tally on mobile</a> to <a href="/guides/tally-outstanding-on-mobile">reconcile a customer balance</a>. Review the <a href="/product-overview">available Syncora reports</a> before sending a statement.</p>';
    }
    const feature = slug.includes('ledger')
        ? '<a href="/guides/tally-ledger-on-mobile">check party balances and download ledger PDFs</a>'
        : /voucher|credit-note/.test(slug)
            ? '<a href="/guides/tally-invoice-pdf-on-mobile">preview and share an invoice PDF</a>'
            : /setup|sync-|odbc|connect|company-selection|android-web/.test(slug)
            ? '<a href="/guides/tallyprime-setup">connect TallyPrime to your phone</a>'
            : '<a href="/guides/tally-reports-on-mobile">review reports from your phone</a>';
    return '<p>Using <a href="/">Tally on mobile</a>? Learn how to ' + feature +
        ' or explore the <a href="/product-overview">Syncora app features</a>.</p>';
}

function tallyReference(slug) {
    const sources = [
        [['enable-tally-odbc-port-9000'], 'pre-requisites-for-integrations', 'Integration prerequisites'],
        [['verify-tally-day-book-totals', 'check-tally-voucher-after-sync', 'tally-financial-year-voucher-filter', 'same-tally-voucher-number-different-entries', 'compare-voucher-and-party-ledger'], 'tally/day-book-tally', 'Find and filter vouchers in Day Book'],
        [['check-syncora-stock-on-phone', 'track-stock-item-name-matches'], 'tally/track-your-inventory-stock-summary-tally', 'Check quantities in Stock Summary'],
        [['review-customer-dues-after-sync', 'tally-credit-note-ledger-check', 'customer-ledger-month-end-checklist', 'compare-tally-ledger-opening-closing-balance'], 'receivables-payables-tracking-methods', 'Track outstanding bills and balances'],
    ];
    const source = sources.find(([slugs]) => slugs.includes(slug));
    return source ? '<p>Verify in TallyHelp · <a href="https://help.tallysolutions.com/' + source[1] + '/">' + source[2] + '</a></p>' : '';
}

function comparisonSummary(slug) {
    if (slug !== 'livekeeping-vs-biz-analyst-vs-syncora') return '';
    return '<section class="cta-box"><h2>Which Tally app should you try first?</h2>' +
        '<ul><li><b>Collections and office review.</b> Try the <a href="/#try">Syncora sample ledger</a> in your browser. Check the effect of a receipt before starting the 90-day trial.</li>' +
        '<li><b>Reports and invoicing.</b> <a href="https://www.livekeeping.com/">LiveKeeping</a> lists over 35 reports. During its 7-day trial, compare the ledger export and documents available with your plan. <a href="/vs/livekeeping">Review the differences</a>.</li>' +
        '<li><b>Field visits.</b> <a href="https://bizanalyst.in/">Biz Analyst</a> offers location check-ins and mobile order entry. Test a complete visit during the 7-day trial and <a href="/vs/bizanalyst">compare account and device costs</a>.</li></ul>' +
        '<p>Annual prices before tax on 1 January 2027: Syncora ₹999 per account, LiveKeeping ₹2,400 / ₹3,750 / ₹5,250 by plan, Biz Analyst ₹3,300 per device and ₹3,000 per additional device. Published by Syncora. Verify current terms with each provider. Review access before testing voucher entry, which can change your books.</p></section>';
}

export function renderResourcePages(articles) {
    articles = articles.map(article => {
        const snippet = articleSnippets[article.slug];
        return snippet ? { ...article, title: snippet[0], description: snippet[1] } : article;
    });
    const published = new Map(articles.map(article => [article.slug, article]));
    const resourceLinks = [
        '/guides/tally-invoice-pdf-on-mobile',
        '/guides/tallyprime-setup',
        '/guides/tally-ledger-on-mobile',
        '/guides/tally-outstanding-on-mobile',
        '/guides/tally-stock-on-mobile',
        '/guides/tally-mobile-hindi',
        '/guides/tally-sync-troubleshooting',
        '/guides/tally-whatsapp-automation',
        '/guides/tally-reports-on-mobile',
        '/guides/tally-erp-9-on-mobile',
        '/vs/livekeeping',
        '/vs/bizanalyst',
    ];
    const link = path => '<li><a href="' + path + '">' + escapeHtml(searchPages[path][0]) + '</a></li>';
    const groups = new Map(['Setup', 'Vouchers and Day Book', 'Ledgers and PDFs', 'Sync troubleshooting',
        'Stock and balances', 'Accountant and team workflows', 'More accounting guides'].map(label => [label, []]));
    for (const article of articles) {
        const group = groups.get(article.category) ?? groups.get('More accounting guides');
        group.push(article);
    }
    const sections = [...groups].filter(([, items]) => items.length);
    const sectionAnchor = label => label.toLowerCase().replaceAll(' ', '-');
    const links = sections.map(([label]) => '<li><a href="#' + sectionAnchor(label) + '">' + escapeHtml(label) + '</a></li>');
    const hub = {
        path: '/resources',
        title: 'TallyPrime Resources & Mobile Guides',
        description: 'Practical guides for setting up Syncora, fixing TallyPrime sync errors, viewing ledgers & reports on mobile, and automating WhatsApp bills.',
        isArticle: false,
        category: 'Resources',
        body: '<nav><a href="/tools">Free tools</a><a href="/live-demo">Live demo</a><a href="/features">Features</a><a href="/solutions">Business guides</a><a href="/hindi">हिंदी</a></nav><h2>Start here</h2><ul>' + resourceLinks.map(link).join('') + '</ul>' +
            (links.length ? '<div class="topics"><h2>Browse by topic</h2><ul>' + links.join('') + '</ul></div>' : '') +
            sections.map(([label, items]) => '<section aria-labelledby="' + sectionAnchor(label) + '"><h2 id="' +
                sectionAnchor(label) + '">' + escapeHtml(label) + '</h2><ul>' + items.map(article =>
                    '<li><a href="/resources/' + article.slug + '">' + escapeHtml(article.title) + '</a></li>').join('') + '</ul></section>').join(''),
    };
    const pages = articles.map(article => ({
        path: '/resources/' + article.slug,
        title: article.slug === 'tally-memory-access-violation-fix' ? 'MAV Error in TallyPrime: Memory Access Violation Checks'
            : article.slug === 'compare-tally-ledger-opening-closing-balance' ? 'Tally Ledger Closing Balance: Formula and Dr/Cr Example'
            : article.title,
        description: article.slug === 'tally-memory-access-violation-fix'
            ? 'A Memory Access Violation (MAV) in TallyPrime can occur when opening a company or importing a voucher. Back up first and check the cause before repair.'
            : article.slug === 'compare-tally-ledger-opening-closing-balance'
            ? 'Compare opening and closing balances in a Tally ledger. Use an invoice and receipt example, then check your Dr or Cr balance with a free calculator.'
            : article.description,
        isArticle: true,
        dateModified: article.dateModified,
        category: article.category || 'TallyPrime Guides',
        body: '<article>' + (article.slug === 'tally-memory-access-violation-fix'
            ? '<section><h2>Does TallyPrime crash with sync paused?</h2><p>Stop automated imports and note the last successful voucher. If Tally opens, check Day Book for the voucher before retrying. If it already exists, do not submit it again. If only a particular import crashes, preserve the original XML privately and reproduce the issue in a disposable test company. If the company will not open, keep the original files intact and contact Tally support.</p><p><a href="https://help.tallysolutions.com/memory-access-violation-errors/">TallyHelp MAV instructions</a> · <a href="/guides/tally-sync-troubleshooting">Check Error 6000 and sync status</a></p></section>'
            : article.slug === 'compare-tally-ledger-opening-closing-balance'
              ? '<h2>How does a receipt change the closing balance?</h2><p>A customer owes ₹5,000 at the start of April (Dr). A ₹2,000 credit sale adds a debit to their ledger. A ₹3,000 receipt adds a credit. The closing balance is ₹5,000 + ₹2,000 − ₹3,000 = ₹4,000 Dr. If your report shows ₹7,000 Dr, check whether the receipt falls within the selected dates.</p><p><a href="/tools/ledger-balance-check">Calculate the closing balance and find the debit or credit difference</a></p>' : '') + comparisonSummary(article.slug) + article.sections.map(section =>
            '<section><h2>' + escapeHtml(section.heading) + '</h2><p>' + escapeHtml(section.body) + '</p></section>').join('') +
            (article.slug === 'tally-memory-access-violation-fix'
                ? '<p><a href="https://help.tallysolutions.com/repair-company-data-tally/">Official TallyPrime repair guide and Edit Log precautions</a></p>'
                : '') +
            (['tally-memory-access-violation-fix', 'compare-tally-ledger-opening-closing-balance'].includes(article.slug)
                ? '<figure><img loading="lazy" width="960" height="660" style="width:100%;max-width:960px;height:auto" src="/learn/ledger.png" alt="Syncora demo party ledger with opening and closing balances"><figcaption><a href="/live-demo?view=ledger">Open this demo ledger</a> with separate sample amounts. Select the same ledger and reporting period as in Tally before comparing balances.</figcaption></figure>'
                : '') +
            tallyReference(article.slug) + productLinks(article.slug) + '</article><h2>Related guides</h2><ul>' + article.relatedPaths.map(link).join('') + relatedReading(article, published) + '</ul>',
    }));
    return [hub, ...pages].map(page => ({ path: page.path, html: articleShell(page) }));
}

