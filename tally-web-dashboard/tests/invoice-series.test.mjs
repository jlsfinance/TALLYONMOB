import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceSeriesKey, recommendSeries, invoiceNumberError} from '../src/lib/invoiceSeries.mjs';
const tax={kind:'TAX INVOICE',series:'Default',prefix:'TX/',next_number:'TX/0012',party_last:'2026-05-10'};
const retail={kind:'RETAIL INVOICE',series:'Default',prefix:'R/',next_number:'R/021',party_last:null};
test('single option is selected; types sharing Default remain separate',()=>{
    assert.equal(recommendSeries([retail]),retail);
    assert.notEqual(invoiceSeriesKey(tax),invoiceSeriesKey(retail));
    assert.notEqual(invoiceSeriesKey(tax),invoiceSeriesKey({...tax,series:'Export'}));
});
test('use last customer sale, require choice on a tie or no history',()=>{
    assert.equal(recommendSeries([retail,tax]),tax);
    assert.equal(recommendSeries([retail,{...tax,party_last:null}]),null);
    assert.equal(recommendSeries([{...retail,party_last:tax.party_last},tax]),null);
});
test('allowed overrides stay in the chosen prefix',()=>{
    assert.equal(invoiceNumberError(tax,'TX/0020'),'');
    for(const n of ['','R/021','TX/1!','TX/12345678901234'])assert.ok(invoiceNumberError(tax,n));
});
test('many named series, multiple suffixes and financial year endings remain distinct',()=>{
    const rows=Array.from({length:1250},(_,i)=>({...tax,series:'Desk '+i,party_last:null}));
    rows[1249].party_last='2026-09-01';
    assert.equal(recommendSeries(rows),rows[1249]);
    const row={...tax,next_number:'TX/0012/26-27'};
    assert.equal(invoiceNumberError(row,'TX/0013/26-27'),'');
    assert.ok(invoiceNumberError(row,'TX/0013/25-26'));
    assert.notEqual(invoiceSeriesKey({...tax,next_number:'TX/0012-A'}),invoiceSeriesKey({...tax,next_number:'TX/0012-B'}));
    assert.equal(new Set(rows.map(invoiceSeriesKey)).size,1250);
});
