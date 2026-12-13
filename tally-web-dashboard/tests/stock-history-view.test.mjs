import test from 'node:test';
import assert from 'node:assert/strict';
import {stockHistoryView} from '../src/lib/stockHistoryView.mjs';

const rows = [
    {voucher_type:'Sales',voucher_date:'2026-05-03',party_name:'North Store',qty_in:0,qty_out:3,qty_delta:-3},
    {voucher_type:'Purchase',voucher_date:'2026-05-01',party_name:'West Store',qty_in:5,qty_out:0,qty_delta:5}
];
const filters = {fromDate:'2026-05-01',toDate:'2026-05-03',party:'',voucherType:'All'};
test('stock history keeps posting order, derives running stock and leaves cached rows intact',()=>{
    const view = stockHistoryView(rows,{opening_stock:10},filters);
    assert.deepEqual(view.rows.map(r=>r.running_stock),[12,15]);
    assert.deepEqual(view.summary,{opening_qty:10,closing_qty:12,total_in_qty:5,total_out_qty:3});
    assert.equal(rows[0].running_stock,undefined);
});
test('local stock history filters by party, date and voucher type without truncation',()=>{
    const many = Array.from({length:10001},()=>rows[0]);
    assert.equal(stockHistoryView(many,{}, {...filters,party:' NORTH '}).rows.length,10001);
    assert.equal(stockHistoryView(rows,{}, {...filters,fromDate:'2026-05-02'}).rows.length,1);
    assert.equal(stockHistoryView(rows,{}, {...filters,voucherType:'Purchase'}).rows[0].party_name,'West Store');
    assert.equal(stockHistoryView(rows,{}, {...filters,party:'missing'}).rows.length,0);
});
