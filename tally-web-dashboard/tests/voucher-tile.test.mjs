import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('Vouchers tiles show assigned numbers once and preserve the original series', async () => {
    const vite = await createServer({ configFile: false, server: { watch: null, middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } });
    try {
        const { default: Card } = await vite.ssrLoadModule('/src/components/shared/TransactionCard.tsx');
        const render = (voucherNumber, showCompactNumber = true) => renderToStaticMarkup(React.createElement(Card, {
            type: 'Sales', amount: 12345, partyName: 'Demo', date: '2026-06-15', status: 'Synced',
            compact: true, voucherNumber, showCompactNumber
        }));
        assert.match(render(' #AR/0001 '), />#AR\/0001</);
        assert.match(render('0'), />#0</);
        for (const value of [undefined, ' ', 'PENDING']) {
            assert.doesNotMatch(render(value), /Voucher number|#PENDING/);
        }
        assert.doesNotMatch(render('123', false), /#123/);
    } finally {
        await vite.close();
    }
});
