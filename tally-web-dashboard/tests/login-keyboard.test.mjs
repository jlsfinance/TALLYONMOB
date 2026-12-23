// Regression: mobile par WhatsApp number box tap karte hi keyboard band
// ho jata tha. Kaaran: keyboard khulne par data-keyboard=true hota hai aur
// CSS poora .il-methods display:none kar deta tha — WhatsApp number/OTP
// input usi ke andar hai, to input gayab, focus gaya, keyboard band.
// Ye test pakka karta hai ki methods tabhi chhupe jab focus uske bahar ho.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/login/InteractiveLogin.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const tsx = readFileSync(new URL('../src/components/login/InteractiveLogin.tsx', import.meta.url), 'utf8');

test('WhatsApp login .il-methods ke andar hai (isiliye use chhupana khatarnak hai)', () => {
    const methods = tsx.indexOf('className="il-methods"');
    const fields = tsx.indexOf('id="il-fields"', methods);
    assert.ok(methods !== -1 && fields > methods);
    assert.match(tsx.slice(methods, fields), /<div hidden=\{expanded\}>\s*<WhatsAppLogin\b[^>]*\/>\s*<\/div>/,
        'WhatsApp stays in il-methods and hides when email opens');
});

test('keyboard CSS .il-methods ko bina shart nahi chhupata', () => {
    // Bina :not(:focus-within) wali display:none rule dobara na aaye:
    // har keyboard rule ka selector dekho — jo rule .il-methods ko hi
    // chhupaye, usme focus ki shart honi chahiye.
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!selector.includes('[data-keyboard=true]')) continue;
        if (!/display\s*:\s*none/.test(body)) continue;
        const hidesMethods = /(^|[\s,:(])\.il-methods(?![\w-])/.test(selector)
            && !selector.includes('.il-methods:not(:focus-within)')
            && !/\.il-methods:has\([^)]*\)\s+\./.test(selector); // andar ke hisse ko chhupana theek hai
        assert.equal(hidesMethods, false, `ye rule keyboard band karega: ${selector.trim()}`);
    }
    assert.match(css, /\.il\[data-keyboard=true\] \.il-methods:not\(:focus-within\) \{display:none\}/);
});

test('keyboard par sajawat (intro/heading) ab bhi chhupti hai taaki jagah bane', () => {
    assert.match(css, /\.il\[data-keyboard=true\] :is\([^)]*\.il-intro[^)]*\) \{display:none\}/);
});
