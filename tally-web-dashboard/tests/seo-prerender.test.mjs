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
    const urlBlocks = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><\/url>/g)];
    assert.ok(urlBlocks.length >= Object.keys(searchPages).length + 34, `Expected >= 59 sitemap URLs, got ${urlBlocks.length}`);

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
        assert.ok(desc.length >= 50 && desc.length <= 160, `Description length ${desc.length} out of bounds [50..160] on ${loc}`);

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

test('landing page and alias expose the same product, FAQ and canonical before JavaScript', () => {
    for (const file of ['index.html','search-pages/syncora.html']) {
        const html = readFileSync(resolve(distDir,file),'utf8');
        const root = html.split('<div id="root">')[1];
        assert.equal((root.match(/<h1\b/g)||[]).length,1);
        const heading = root.match(/<h1[^>]*>(.*?)<\/h1>/s)[1].replace(/<[^>]*>/g,'');
        assert.equal(heading, 'Tally on mobile and web.');
        assert.ok(html.includes('<link rel="canonical" href="'+siteOrigin+'/"'));
        assert.equal((html.match(/type="application\/ld\+json"/g)||[]).length,1);
        const graph = JSON.parse(html.match(/type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
        const faq = graph.find(node=>node['@type']==='FAQPage').mainEntity;
        const visible = [...root.matchAll(/<details><summary>([^<]*)[\s\S]*?<\/summary><p>(.*?)<\/p><\/details>/g)];
        assert.ok(visible.length>=6);
        assert.deepEqual(visible.map(([,q,a])=>[decodeEntities(q),decodeEntities(a)]),
            faq.map(item=>[item.name,item.acceptedAnswer.text]));
        assert.ok(root.includes('href="/login"') && root.includes('href="#how-it-works"'));
        assert.ok(root.includes('Sample data'));
        assert.equal((root.match(/aria-pressed="true"/g)||[]).length,1);
    }
});

test('resource articles link to product features and the homepage inside the article', () => {
    const sitemap = readFileSync(sitemapPath, 'utf8');
    const articles = [...sitemap.matchAll(/<loc>([^<]+\/resources\/[^<]+)<\/loc>/g)];
    assert.ok(articles.length > 0);
    const titles = new Set();
    for (const [,url] of articles) {
        const html = readFileSync(htmlPathFor(url), 'utf8');
        const body = html.split('<article>')[1]?.split('</article>')[0] || '';
        assert.ok(body.includes('href="/"') && body.includes('href="/product-overview"'), url);
        assert.ok(body.includes('href="/guides/'), url);
        const related = new Set([...html.matchAll(/href="(\/resources\/[a-z0-9-]+)"/g)].map(match => match[1]));
        related.delete(new URL(url).pathname);
        assert.ok(related.size >= 2, url);
        const title = html.match(/<title>([^<]+)/)[1];
        assert.ok(!title.endsWith('…'), title);
        assert.ok(!titles.has(title), title);
        titles.add(title);
    }
});

test('all sitemap URLs are reachable from the homepage without executing JavaScript', () => {
    const sitemap = readFileSync(sitemapPath, 'utf8');
    const pages = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname));
    const reached = new Set(['/']);
    for (const path of reached) {
        const html = readFileSync(htmlPathFor(siteOrigin + path), 'utf8');
        assert.equal((html.match(/<h1\b/g) || []).length, 1, path);
        for (const [,href] of html.matchAll(/<a\b[^>]*\bhref="(\/[^"]*)"/gi)) {
            const next = new URL(href,siteOrigin).pathname;
            if (/^\/(guides|vs|resources)\//.test(next)) assert.ok(pages.has(next), path + ' links to missing ' + next);
            if (pages.has(next)) reached.add(next);
        }
        if (/^\/(guides\/|vs\/|product-overview$|for-accountants$)/.test(path)) {
            assert.doesNotMatch(html, /<script\b[^>]*\bsrc=|rel="modulepreload"/, path);
        }
    }
    assert.deepEqual([...pages].filter(path => !reached.has(path)), []);
});

test('public search bots have access and the AI reference matches product behavior', () => {
    const robots = readFileSync(resolve(distDir,'robots.txt'),'utf8');
    for (const bot of ['Googlebot','bingbot','OAI-SearchBot','PerplexityBot','Claude-SearchBot']) {
        const group = robots.split(/\r?\n\r?\n/).find(text => text.includes('User-agent: ' + bot));
        assert.match(group, /^Allow: \/\r?$/m);
        assert.doesNotMatch(group, /^Disallow: \/\r?$/m);
    }
    const reference = readFileSync(resolve(distDir,'llms.txt'),'utf8');
    assert.doesNotMatch(reference,/never writes/i);
    assert.match(reference,/write back/i);
    const home = readFileSync(resolve(distDir,'index.html'),'utf8');
    const graph = JSON.parse(home.match(/type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
    const page = graph.find(n => n['@type'] === 'WebPage');
    const app = graph.find(n => n['@type'] === 'SoftwareApplication');
    assert.equal(page.mainEntity['@id'],app['@id']);
    assert.ok(home.includes(app.installUrl));
});

test('the public domain is consistent in discovery files, social previews and schema', () => {
    assert.equal(siteOrigin, 'https://tallyonmob.com');
    const read = file => readFileSync(resolve(distDir, file), 'utf8');
    for (const file of ['sitemap.xml', 'robots.txt', 'llms.txt', 'index.html', 'app-shell.html']) {
        assert.doesNotMatch(read(file), /vercel\.app|__SYNCORA_SITE_ORIGIN__/, file);
    }
    assert.deepEqual(read('robots.txt').split(/\r?\n/).filter(line => /^sitemap:/i.test(line)), ['Sitemap: ' + siteOrigin + '/sitemap.xml']);
    const urls = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    assert.equal(new Set(urls).size, urls.length);
    for (const url of urls) {
        assert.equal(new URL(url).origin, siteOrigin);
        const html = readFileSync(htmlPathFor(url), 'utf8');
        assert.doesNotMatch(html, /tallyonmob\.vercel\.app|__SYNCORA_SITE_ORIGIN__/, url);
        assert.ok(html.includes('property="og:url" content="' + url + '"'), url);
        for (const key of ['og:image', 'twitter:image']) {
            assert.ok(html.includes('"' + key + '" content="' + siteOrigin + '/syncora-social.png"'), url);
        }
    }
});

test('signed-out landing uses a separate client and links to the invoice guide', () => {
    const html = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /rel="modulepreload"/);
    const client = html.match(/import\("\/([^"]*landing-client-[^"]+\.js)"\)/);
    assert.ok(client && existsSync(resolve(distDir, client[1])));
    assert.ok(html.includes('href="/guides/tally-invoice-pdf-on-mobile"'));
    for (const [slug, source] of [['livekeeping', 'www.livekeeping.com'], ['bizanalyst', 'bizanalyst.in']]) {
        const comparison = readFileSync(resolve(distDir, 'search-pages/vs', slug + '.html'), 'utf8');
        assert.ok(comparison.includes('href="https://' + source + '/"'));
    }
});

test('the demo and customer guides work from the public HTML', () => {
    const home = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    assert.ok(home.includes('id="try"') && home.includes('href="#try"'));
    assert.ok(home.includes('26,400'));
    for (const slug of ['tally-stock-on-mobile', 'tally-outstanding-on-mobile', 'tally-mobile-hindi']) {
        const guide = readFileSync(resolve(distDir, 'search-pages/guides', slug + '.html'), 'utf8');
        assert.ok(home.includes('href="/guides/' + slug + '"'));
        assert.ok(guide.includes('href="/#try"') && guide.includes('FAQPage'));
        if (slug.endsWith('hindi')) {
            assert.ok(guide.includes('lang="hi-IN"') && guide.includes('content="hi_IN"'));
            assert.ok(guide.includes('"inLanguage":"hi-IN"'));
        }
    }
    const comparison = readFileSync(resolve(distDir, 'search-pages/resources/livekeeping-vs-biz-analyst-vs-syncora.html'), 'utf8');
    assert.ok(comparison.includes('href="https://www.livekeeping.com/"'));
    assert.ok(comparison.includes('href="https://bizanalyst.in/"'));
});

test('the homepage and its alias offer customer feedback without unattributed ratings', () => {
    for (const file of ['index.html','search-pages/syncora.html']) {
        const html = readFileSync(resolve(distDir, file), 'utf8');
        assert.ok(html.includes('href="#reviews"') && html.includes('id="reviews"'));
        assert.ok(html.includes('Write a review') && html.includes('Share your story'));
        const schema = JSON.parse(html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)[1]);
        assert.doesNotMatch(JSON.stringify(schema), /"aggregateRating"|"reviewRating"/);
        assert.ok(html.includes('Feature reviews · By OpenAI Codex') && html.includes('₹1,500 Cr') && html.includes('₹1,260') && html.includes('href="/reviews"'));
        const consent = html.match(/<input[^>]*name="permission"[^>]*>/)?.[0];
        assert.ok(consent && !consent.includes('checked') && !consent.includes('required'));
    }
});

test('read-only pages avoid app downloads while forms keep their runtime', () => {
    for (const path of ['/about', '/support', '/security', '/trust-center', '/privacy', '/terms', '/refund']) {
        const html = readFileSync(htmlPathFor(siteOrigin + path), 'utf8');
        assert.doesNotMatch(html, /rel="modulepreload"|<script type="module"|id="native-boot-splash"/, path);
        assert.match(html, /href="\/login|href="\/contact|href="\/support/, path);
    }
    for (const path of ['/contact', '/pricing']) {
        assert.match(readFileSync(htmlPathFor(siteOrigin + path), 'utf8'), /<script type="module"/, path);
    }
    assert.match(readFileSync(htmlPathFor(siteOrigin + '/about'), 'utf8'), /id="guide-sources"/);
});

test('publisher identity, product facts and AI reference links agree', () => {
    const sitemap = readFileSync(sitemapPath, 'utf8');
    const readGraph = html => JSON.parse(html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)[1])['@graph'];
    const about = readFileSync(htmlPathFor(siteOrigin + '/about'), 'utf8');
    const graph = readGraph(about);
    const product = graph.find(node => node['@type'] === 'SoftwareApplication');
    const org = graph.find(node => node['@type'] === 'Organization');
    assert.equal(graph.find(node => node['@type'] === 'AboutPage').mainEntity['@id'], product['@id']);
    assert.equal(product.publisher['@id'], org['@id']);
    assert.ok(about.includes(product.offers[0].description));
    for (const [, url] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        const nodes = readGraph(readFileSync(htmlPathFor(url), 'utf8'));
        assert.deepEqual(nodes.find(node => node['@type'] === 'Organization'), org, url);
    }
    const reference = readFileSync(resolve(distDir, 'llms.txt'), 'utf8');
    for (const id of ['product-facts', 'sync-timing', 'write-back', 'guide-sources']) {
        assert.ok(about.includes('id="' + id + '"') && reference.includes(siteOrigin + '/about#' + id), id);
    }
});

test('trust section and CA enquiry use real pages with disclosed pricing units',()=>{
    const page=path=>readFileSync(htmlPathFor(siteOrigin+path),'utf8');
    for(const value of ['Lavneet Rathi','Holi Chawk','343029','/ca-partners','₹1,178.82','₹2,400','₹3,300','/account-deletion'])
        assert.ok(page('/').includes(value),value);
    assert.ok(page('/ca-partners').includes('/contact?topic=ca-partner'));
    assert.ok(page('/ca-partners').includes('No commission is promised'));
    assert.ok(page('/vs/bizanalyst').includes('₹3,300/year per device'));
    assert.ok(page('/vs/livekeeping').includes('₹5,250'));
});

test('Hindi setup and pricing links resolve in prerendered HTML', () => {
    for (const [from, to] of [
        ['/pricing', '/hindi/pricing'],
        ['/guides/tally-mobile-hindi', '/hindi'],
        ['/hindi', '/guides/tally-mobile-hindi'],
    ]) {
        const html = readFileSync(htmlPathFor(siteOrigin + from), 'utf8');
        assert.ok(html.includes('href="' + to + '"'), from + ' should link to ' + to);
        assert.ok(existsSync(htmlPathFor(siteOrigin + to)), 'Missing page ' + to);
    }
});
