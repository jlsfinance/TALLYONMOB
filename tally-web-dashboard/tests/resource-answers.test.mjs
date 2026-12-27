import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApprovedArticles, readArticle, renderResourcePages } from '../scripts/seo-content.mjs';

const articles = await loadApprovedArticles();
const pages = new Map(renderResourcePages(articles).map(({ path, html }) => [path, html]));

test('resource answers are visible and article dates match the byline', () => {
    assert.ok(articles.length);
    for (const article of articles) {
        const html = pages.get('/resources/' + article.slug);
        const graph = JSON.parse(html.match(/<script[^>]* type="application\/ld\+json">(.+?)<\/script>/s)[1])['@graph'];
        const schema = graph.find(node => node['@type'] === 'Article');
        assert.ok(schema.dateModified && schema.dateModified === article.dateModified, article.slug);
        assert.ok(html.includes('<time datetime="' + schema.dateModified + '">' + schema.dateModified + '</time>'));
        assert.ok(html.includes('By <a href="/about">Syncora</a>'));
        assert.match(html, /<section><h2>[^<]+\?<\/h2><p>[^<]{60,}<\/p>/, article.slug);
    }
});

test('invalid editorial dates are rejected', () => {
    for (const dateModified of ['2026-02-30', 'today', 20261227]) {
        assert.throws(() => readArticle(JSON.stringify({ ...articles[0], dateModified }), articles[0].slug));
    }
});

test('repair warning precedes instructions and links to TallyHelp', () => {
    const html = pages.get('/resources/tally-memory-access-violation-fix');
    assert.match(html, /remove Edit Log history.*Troubleshooting.*help\.tallysolutions\.com\/repair-company-data-tally/s);
    assert.doesNotMatch(html, /antivirus exclusion list/i);
});
