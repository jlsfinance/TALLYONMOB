import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { siteOrigin } from '../src/config/searchPages.mjs'

const read = name => readFileSync('dist/' + name, 'utf8')
const paths = new Set(Array.from(read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g), m => new URL(m[1]).pathname))
const links = new Map()
for (const path of paths) {
    const html = read(path === '/' ? 'index.html' : 'search-pages' + path + '.html')
    const targets = new Set()
    for (const [,href] of html.matchAll(/<a\s[^>]*?href="([^"]+)"/gi)) {
        const url = new URL(href, siteOrigin + path)
        if (url.origin === siteOrigin && url.pathname !== path) targets.add(url.pathname)
    }
    links.set(path, targets)
}

test('all sitemap pages are reachable from the homepage within two links', () => {
    const reachable = new Set(['/'])
    for (let depth = 0; depth < 2; depth++) {
        for (const page of [...reachable]) {
            for (const target of links.get(page)) if (paths.has(target)) reachable.add(target)
        }
    }
    assert.deepEqual([...paths].filter(p => !reachable.has(p)), [])
})

test('public workflow links resolve to published pages', () => {
    for (const [from,targets] of links) {
        for (const target of targets) {
            if (/^\/(tools|guides|features|hindi|solutions|resources)\//.test(target)) {
                assert.ok(paths.has(target), from + ' -> ' + target)
            }
        }
    }
})

test('contextual links follow tasks instead of catalogue order', () => {
    const qr = links.get('/tools/upi-qr-code-generator')
    assert.ok(qr.has('/tools/tally-invoice-generator'))
    assert.ok(qr.has('/tools/payment-reminder-generator'))
    assert.ok(!qr.has('/tools/tally-shortcut-keys'))
    assert.ok(links.get('/guides/tally-mobile-hindi').has('/hindi/pricing'))
    assert.ok(links.get('/features/tally-on-web').has('/security'))
    assert.ok(links.get('/resources/syncora-connector-run-checklist').has('/download'))
    assert.ok(links.get('/resources/tally-ledger-pdf-date-range').has('/tools/ledger-statement-generator'))
})
