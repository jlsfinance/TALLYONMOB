import test from 'node:test';
import assert from 'node:assert/strict';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {pendingInvoice} from '../src/lib/pendingInvoice.mjs';

for (const mrp of [true,false]) {
    test('Invoice quantity total aligns with item quantities, MRP ' + mrp, async () => {
        const items = [1,2,3,4,5].map(quantity => ({
            quantity, unit:'pcs', stock_item_name:'Item '+quantity,
            rate:135*quantity, amount:135*quantity*quantity,
            ...(mrp ? {mrp_rate:150*quantity} : {})
        }));
        const doc = pendingInvoice({invoice:{net_amount:8228.25, taxable_amount:7425, igst_amount:803.25},
            items,statusLabel:'Test'}, {name:'Test'});
        const pdf = await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
        try {
            const page = await pdf.getPage(1);
            const content = await page.getTextContent();
            const right = text => {
                const item = content.items.find(i => i.str === text);
                assert.ok(item, text);
                return item.transform[4]+item.width;
            };
            assert.ok(Math.abs(right('15 pcs')-right('1 pcs')) < 1);
            assert.ok(Math.abs(right('Rs. 8,228.25')-right('3,375.00')) < 1);
        } finally {
            await pdf.destroy();
        }
    });
}
