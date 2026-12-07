import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { searchPages, siteOrigin } from '../src/config/searchPages.mjs';

const distDir = resolve('dist');
const sitemapPath = resolve(distDir, 'sitemap.xml');

function decodeEntities(value) {
    return value
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

function htmlPathFor(url) {
    const { pathname } = new URL(url);
    if (pathname === '/') return resolve(distDir, 'index.html');
    return resolve(distDir, 'search-pages' + pathname + '.html');
}

test('sitemap and every prerendered public page meet technical SEO invariants', () => {
    assert.ok(existsSync(sitemapPath), 'dist/sitemap.xml must exist — run npm run build:web first');
    const sitemap = readFileSync(sitemapPath, 'utf8');
    const urlBlocks = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod><\/url>/g)];
    assert.ok(urlBlocks.length >= Object.keys(searchPages).length + 34, `Expected >= 55 sitemap URLs, got ${urlBlocks.length}`);

    const locs = new Set(urlBlocks.map((m) => m[1]));
    for (const path of Object.keys(searchPages)) {
        const expected = new URL(path, siteOrigin).href;
        assert.ok(locs.has(expected), `Missing sitemap URL: ${expected}`);
    }
    assert.ok(locs.has(`${siteOrigin}/resources`), 'Missing /resources in sitemap.xml');

    for (const [, loc] of urlBlocks) {
        const filePath = htmlPathFor(loc);
        assert.ok(existsSync(filePath), `Missing prerendered HTML for ${loc}: ${filePath}`);
        const html = readFileSync(filePath, 'utf8');

        const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
        assert.ok(titleMatch, `Missing <title> on ${loc}`);
        const title = decodeEntities(titleMatch[1]).trim();
        assert.ok(title.length >= 10 && title.length <= 60, `Title length ${title.length} out of bounds [10..60] on ${loc}: "${title}"`);

        const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
        assert.ok(descMatch, `Missing meta description on ${loc}`);
        const desc = decodeEntities(descMatch[1]).trim();
        assert.ok(desc.length >= 50 && desc.length <= 165, `Description length ${desc.length} out of bounds [50..165] on ${loc}`);

        const robotsMatch = html.match(/<meta\s+name="robots"\s+content="([^"]*)"/i);
        assert.ok(robotsMatch && robotsMatch[1].includes('index, follow'), `Missing index, follow robots directive on ${loc}`);

        const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i);
        assert.ok(canonicalMatch, `Missing canonical link on ${loc}`);
        assert.equal(canonicalMatch[1], loc, `Canonical mismatch on ${loc}`);

        const jsonLdScripts = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
        assert.equal(jsonLdScripts.length, 1, `Expected exactly 1 JSON-LD script on ${loc}, found ${jsonLdScripts.length}`);
        const parsedSchema = JSON.parse(jsonLdScripts[0][1]);
        assert.equal(parsedSchema['@context'], 'https://schema.org', `Invalid JSON-LD @context on ${loc}`);

        assert.ok(/<h1\b[^>]*>/i.test(html), `Missing <h1> on ${loc}`);
        const internalLinks = [...html.matchAll(/<a\b[^>]*\bhref="\/[^"]*"/gi)];
        assert.ok(internalLinks.length >= 2, `Expected >= 2 internal links on ${loc}, got ${internalLinks.length}`);
    }
});

test('homepage, comparison pages, pricing, and about page include expected money content and links', () => {
    const homeHtml = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    for (const target of [
        '/vs/livekeeping',
        '/vs/bizanalyst',
        '/pricing',
        '/resources',
        '/guides/tally-whatsapp-automation',
        '/guides/tally-reports-on-mobile',
        '/guides/tally-erp-9-on-mobile',
        '/for-accountants',
    ]) {
        assert.ok(homeHtml.includes(`href="${target}"`), `Homepage missing internal link to ${target}`);
    }

    for (const comparePath of ['vs/livekeeping.html', 'vs/bizanalyst.html']) {
        const html = readFileSync(resolve(distDir, 'search-pages', comparePath), 'utf8');
        assert.ok(html.includes('<table'), `${comparePath} missing comparison table`);
        assert.ok(html.includes('FAQPage'), `${comparePath} missing FAQPage schema`);
    }

    const pricingHtml = readFileSync(resolve(distDir, 'search-pages/pricing.html'), 'utf8');
    assert.ok(pricingHtml.includes('₹159') && pricingHtml.includes('₹599') && pricingHtml.includes('₹999'), 'Pricing page missing INR plan amounts');
    assert.ok(pricingHtml.includes('FAQPage'), 'Pricing page missing FAQPage schema');

    const aboutHtml = readFileSync(resolve(distDir, 'search-pages/about.html'), 'utf8');
    const aboutLinks = [...aboutHtml.matchAll(/<a\b[^>]*\bhref="\/[^"]*"/gi)];
    assert.ok(aboutLinks.length >= 5, `About page should have >= 5 internal outgoing links, got ${aboutLinks.length}`);
});
