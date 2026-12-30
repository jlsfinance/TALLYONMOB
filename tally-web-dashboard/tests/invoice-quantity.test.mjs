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
            const hsn=content.items.find(i=>i.str==='HSN/SAC');
            for(const label of ['Total','IGST']) assert.ok(right(label)<hsn.transform[4]);
            assert.ok(Math.abs(right('15 pcs')-right('1 pcs')) < 1);
            assert.ok(Math.abs(right('₹ 8,228.25')-right('3,375.00')) < 1);
        } finally {
            await pdf.destroy();
        }
    });
}

test('Mixed units keep the quantity total blank and unused price columns collapse',async()=>{
    const items=[{quantity:10,unit:'BOX',amount:2000,rate:200,gst_rate:18,mrp_modified:false},
        {quantity:100,unit:'PCS',amount:5000,rate:50,gst_rate:5,raw_data:{line_index:1}}];
    const doc=pendingInvoice({items,invoice:{taxable_amount:7000,cgst_amount:305,sgst_amount:305,net_amount:7610}},{});
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {
        const page=await pdf.getPage(1);
        const {items:text}=await page.getTextContent();
        const labels=text.map(t=>t.str);
        assert.ok(labels.includes('10 BOX') && labels.includes('100 PCS'));
        assert.ok(labels.includes('₹ 7,610.00'));
        assert.doesNotMatch(labels.join(' '),/110 (BOX|PCS)|MRP|Discount/);
        const hsn=text.find(t=>t.str==='HSN/SAC');
        for(const label of ['CGST','SGST','Total']) {
            const entry=text.find(t=>t.str===label);
            assert.ok(entry.transform[4]+entry.width<hsn.transform[4]);
        }
    } finally {
        await pdf.destroy();
    }
});

test('MRP and discount stay empty beside the BOX total on the last page',async()=>{
    const items=Array.from({length:25},()=>({
        quantity:'10',unit:'BOX',stock_item_name:'Tiles',rate:200,amount:1800,
        raw_data:{mrp_rate:250},discount_percent:10
    }));
    const doc=pendingInvoice({items,invoice:{net_amount:45000,taxable_amount:45000}},{});
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {
        assert.ok(pdf.numPages>1);
        const page=await pdf.getPage(pdf.numPages);
        const {items:cells}=await page.getTextContent();
        const find=str=>cells.find(c=>c.str===str);
        const qty=find('250 BOX');
        const right=c=>c.transform[4]+c.width;
        assert.ok(Math.abs(right(qty)-right(find('10 BOX')))<1);
        assert.ok(qty.transform[4]>right(find('GST')));
        assert.ok(right(qty)<find('MRP').transform[4]);
        assert.ok(find('Discount'));
        assert.ok(Math.abs(qty.transform[5]-find('Total').transform[5])<1);
    } finally {
        await pdf.destroy();
    }
});
