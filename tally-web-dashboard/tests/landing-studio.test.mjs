import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { homepageFaqs } from '../src/config/searchPages.mjs';

const home = readFileSync('dist/index.html', 'utf8');

test('public landing shows connector, trial, demo and sign in before hydration', () => {
    const hero = home.match(/<section class="sc-hero"[\s\S]*?<\/section>/)?.[0] ?? '';
    for (const href of ['https://tallyonmob.com/api/connector-download', '/login?mode=signup', '#tour', '/download']) {
        assert.ok(hero.includes('href="' + href + '"'), href);
    }
    assert.match(home, /<a [^>]*href="\/login"[^>]*>Sign in<\/a>/);
    assert.match(hero, /Sample data/);
    for (const view of ['Sales', 'Parties', 'Stock']) {
        assert.ok(hero.includes(view + '</button>'), view);
    }
});

test('TaxOne has a public section, a clean external URL and a matching FAQ', () => {
    assert.match(home, /href="#taxone"/);
    const section = home.match(/<section id="taxone"[\s\S]*?<\/section>/)?.[0] ?? '';
    assert.match(section, /href="https:\/\/taxone\.tallyonmob\.com\/" target="_blank" rel="noopener noreferrer"/);
    assert.doesNotMatch(section, /<(iframe|form|input)\b/);
    assert.doesNotMatch(home, /taxone\.onrender\.com/);
    const faq = homepageFaqs.find(item => item.answer.includes('TaxOne'));
    assert.ok(faq && home.includes(faq.question) && home.includes(faq.answer));
});
