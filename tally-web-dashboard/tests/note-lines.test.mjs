import test from 'node:test';
import assert from 'node:assert/strict';
import {documentStock,noteLines} from '../src/lib/noteLines.mjs';
import {buildVoucherPdf,pdfColumns} from '../src/lib/buildVoucherPdf.mjs';
import {invoiceGstSummary} from '../src/lib/invoiceLineGst.mjs';

for (const [type,base,tax,total] of [['Credit Note',338.98,30.51,400],['Debit Note',147.09,13.24,173.57]]) {
    const debit = type==='Credit Note';
    const ledger = 'CD ON CEMENT WITH GST@18%';
    const entries = [[ledger,base],['CGST',tax],['SGST',tax],['ACC LIMITED',total]].map(([ledger_name,amount],i)=>
        ({ledger_name,amount,is_debit:i===3?!debit:debit}));
    async function print(items) {
        const invoice={voucher_type:type,invoice_number:'1234',invoice_date:'2026-10-08',party_ledger_name:'ACC LIMITED',
            taxable_amount:base,item_subtotal:base,net_amount:total,cgst_amount:tax,sgst_amount:tax,
            tally_invoice_details:{original_invoice_number:'INV-453',original_invoice_date:'2026-10-01'}};
        const companyInfo={name:'AMAN TRADERS'};
        const doc=await buildVoucherPdf({invoice,companyInfo,items,template:'classic',hidden:[],ledgerLineEntries:entries,
            columnVisibility:pdfColumns(items,invoice,companyInfo,[]),hsnSummary:invoiceGstSummary(items,invoice)});
        const text=doc.internal.pages[1].join(' ');
        for (const label of [type+' No.','Particulars','INV-453',base.toFixed(2),total.toFixed(2)]) assert.ok(text.includes(label),label);
        return text;
    }
    test(type+' gives inventory priority over ledgers and embedded copies',async()=>{
        const stock=[{stock_item_name:'Cement A',quantity:2,unit:'BAG',rate:50,amount:100,gst_rate:18,hsn_code:'25232930'},
            {stock_item_name:'Cement B',quantity:1,unit:'BAG',rate:base-100,amount:base-100,gst_rate:18}];
        const voucher={voucher_type:type};
        assert.equal(documentStock(stock,{InventoryEntries:[stock[0]]},voucher),stock);
        assert.equal(documentStock([],{InventoryEntries:stock},voucher),stock);
        const {items,adj}=noteLines(stock,entries,type,'ACC LIMITED',total,2*tax);
        assert.equal(items,stock);
        assert.deepEqual(adj.rows,[]);
        const text=await print(items);
        for (const field of ['Cement A','Cement B','BAG','25232930','50.00']) assert.ok(text.includes(field),field);
        assert.ok(!text.includes(ledger));
    });
    test(type+' ledger-only prints particulars without inventing stock',async()=>{
        const {items,adj}=noteLines([],entries,type,'ACC LIMITED',total,2*tax);
        assert.equal(items.length,1);
        assert.equal(items[0].amount,base);
        assert.equal(items[0].gst_rate,18);
        assert.deepEqual(adj.rows,[]);
        assert.ok((await print(items)).includes(ledger));
    });
}

test('split return ledgers do not duplicate the goods or hide freight',()=>{
    const items=[{amount:100},{amount:200}];
    const entries=[['Return A',100],['Return B',200],['Freight Insurance',5]]
        .map(([ledger_name,amount])=>({ledger_name,amount,is_debit:true}));
    const {adj}=noteLines(items,entries,'Credit Note','ACC LIMITED',305,0);
    assert.deepEqual(adj.rows,[{label:'Freight Insurance',amount:5}]);
});
