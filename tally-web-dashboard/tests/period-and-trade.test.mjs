import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileLedgerPeriod } from '../src/lib/ledgerPeriod.mjs';
import { tradeReport, tradeTypes } from '../src/lib/tradeReports.mjs';
import { fetchFinancialStatementInputs, computeProfitAndLoss } from '../src/lib/financialStatements.mjs';

test('selected ledger period counts pre-period movement once and shows a provisional closing on mismatch',()=>{
    const vouchers = ['2025-06-02','2026-04-02','2026-05-03','2026-06-04','2026-06-06','2026-07-01']
        .map((voucher_date,id)=>({id,voucher_date,is_cancelled:id===4,is_optional:id===5}));
    const entries=[500,30,-25,4,1000,80].map((amount,voucher_id)=>({amount,voucher_id,is_debit:amount>0}));
    const run = closing=>reconcileLedgerPeriod(vouchers,entries,100,'2026-05-01','2026-05-31',closing,'2026-12-08');
    const p=run(109);
    assert.equal(p.opening,130);
    assert.equal(p.closing,105);
    assert.equal(p.openingVerified,true);
    assert.equal(p.transactions.length,1);
    assert.equal(run(110).closing,105);
    assert.equal(run(110).openingVerified,false);
    assert.equal(run(110).reconciliationGap,-1);
});

test('trade reports cover custom voucher families, cancelled rows, month ordering and bill-level totals',()=>{
    assert.deepEqual(tradeTypes([{name:'Retail',parent:'Sales'},{name:'Local',parent:'Retail'},{name:'Receipt',parent:'Receipt'}],'Sales'),['Sales','Retail','Local']);
    const rows = [
        {id:1,voucher_date:'2027-01-01',voucher_type:'Sales',party_name:' A',total_amount:70.1},
        {id:2,voucher_date:'2026-12-31',voucher_type:'Retail',party_name:'a ',total_amount:-55.2},
        {id:3,voucher_date:'2026-12-31',is_cancelled:true,total_amount:-66},
        {id:4,voucher_date:'2026-12-31',is_optional:true,total_amount:66}
    ];
    for (const report of ['sales-month','sales-bills','sales-ledger','sales-vtype','sales-lg','top-customer','top-supplier']) {
        assert.equal(tradeReport(rows,report).reduce((sum,r)=>sum+Math.round(r.value*100),0),12530);
    }
    assert.deepEqual(tradeReport(rows,'sales-month').map(r=>r.date),['2026-12','2027-01']);
    assert.equal(tradeReport(rows,'sales-lg',[{name:'A',parent:'Local'}])[0].label,'Local');
    assert.equal(tradeReport(rows,'sales-ledger').length,1);
});
test('item rankings separate units and sort on the requested metric',()=>{
    const rows=[{voucher_stock_entries:[
        {stock_item_name:'Box',unit:'kg',quantity:3,amount:60},
        {stock_item_name:'Box',unit:'pc',quantity:1,amount:80},
        {stock_item_name:'Other',unit:'pc',quantity:8,amount:500,is_deleted:true}
    ]}];
    for(const dir of ['sold','purchased']){
        assert.equal(tradeReport(rows,'items-'+dir+'-qty')[0].unit,'kg');
        assert.equal(tradeReport(rows,'items-'+dir+'-value')[0].unit,'pc');
    }
    assert.equal(tradeReport(rows,'sales-item').length,2);
});
test('financial inputs keep ledgers beyond 1000 and reconstruct a custom opening',async()=>{
    const rows=Array.from({length:1007},(_,id)=>({ledger_id:id}));
    const query = {order(){return this},range:(a,b)=>({data:rows.slice(a,b+1)})};
    const groups = {select(){return this},eq(){return this},order(){return this},range(){return {data:[]}}};
    const db={from:()=>groups,rpc:name=>name.includes('ledger') ? query : {data:[{
        snapshot_opening_value:12,reconstructed_opening_value:35,snapshot_closing_value:50
    }]}};
    const data=await fetchFinancialStatementInputs(db,'demo','2026-12-01','2026-12-13');
    assert.equal(data.summaryRows.length,1007);
    assert.equal(computeProfitAndLoss([],[],data.stockSummary).openingStock,35);
});

test('a provisional statement prints the computed balance with its warning',async()=>{
    const {createLedgerStatementPdf}=await import('../src/lib/ledgerStatementPdf.mjs');
    const pdf=createLedgerStatementPdf({
        company:{name:'Sample'},partyName:'Demo',from:'2026-05-01',to:'2026-05-31',
        openingBalance:130.25,closingBalance:105.25,openingVerified:false,
        debit:[],credit:[['03-May-26','Receipt','25.00']],debitTotal:0,creditTotal:25
    }).output();
    assert.ok(pdf.includes('130.25') && pdf.includes('105.25'));
    assert.ok(pdf.includes('Provisional balances'));
    assert.ok(!pdf.includes('Unverified'));
});
