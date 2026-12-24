import test from 'node:test';
import assert from 'node:assert/strict';
import {loadFamilies, voucherFamilies, familyOf, postedVoucher} from '../src/lib/voucherFamilies.mjs';
import {salesFigures} from '../src/lib/bookLists.mjs';
import {salesQueries} from '../src/lib/salesReads.mjs';
import {loadTrade, tradeReport} from '../src/lib/tradeReports.mjs';
import {mergeVoucherQueue} from '../src/lib/voucherQueue.mjs';

const start='2026-04-01', end='2027-03-31';
const masters=[
    {name:'TAX INVOICE',parent:'Sales'}, {name:'RETAIL INVOICE',parent:'Sales'},
    {name:'Online',parent:' retail  invoice '}, {name:'Local buys',parent:'Purchase'},
    {name:'Bank in',parent:'Receipt'}, {name:'Bank out',parent:'Payment'},
    {name:'Customer return',parent:'Credit Note'}, {name:'Vendor return',parent:'Debit Note'},
    {name:'Adjustment',parent:'Journal'}, {name:'Transfer',parent:'Contra'}
];
const vouchers=masters.map(({name},i)=>({id:String(i),voucher_type:name,voucher_date:start,total_amount:-(i+1)}));
for (const flag of ['is_deleted','is_cancelled','is_optional']) vouchers.push({...vouchers[0],id:flag,[flag]:true});
vouchers.push({...vouchers[0],id:'old',voucher_date:'2026-03-31'});
function database(){
    return {from(table){
        let rows=table==='voucher_types'?masters:vouchers;
        return {
            select(){return this}, order(){return this},
            eq(k,v){assert.equal(k,'company_id');assert.equal(v,'A');return this},
            not(k){rows=rows.filter(r=>!r[k]);return this},
            or(){return this.not('is_deleted')},
            gte(k,v){rows=rows.filter(r=>r[k]>=v);return this},
            lte(k,v){rows=rows.filter(r=>r[k]<=v);return this},
            in(k,values){rows=rows.filter(r=>values.includes(r[k]));return this},
            range(a,b){return {data:rows.slice(a,b+1),count:rows.length}}
        };
    }};
}
test('all eight families keep their labels, nested masters and company scope',async()=>{
    const types=await loadFamilies(database(),'A');
    const rows=mergeVoucherQueue(vouchers.slice(0,10).map(types.classify),[],{start,end});
    for(const [index,type] of ['Sales','Sales','Sales','Purchase','Receipt','Payment','Credit Note','Debit Note','Journal','Contra'].entries()){
        const row=rows.find(r=>r.id===String(index));
        assert.equal(row.voucher_type,masters[index].name);
        assert.equal(familyOf(row),type);
        assert(types.names(type).includes(row.voucher_type));
    }
    assert.equal(voucherFamilies([{name:'TAX INVOICE',parent:'Purchase'}]).family('tax invoice'),'Purchase');
    assert.equal(types.family('tax invoice'),'Sales');
    assert.equal(types.family('Proforma Invoice'),'Proforma Invoice');
    const cycle=voucherFamilies([{name:'X',parent:'Y'},{name:'Y',parent:'X'}]);
    assert.equal(cycle.family('X'),'X');
    assert.equal(familyOf({voucher_type:'  Sales   Invoice '}),'Sales');
    assert.equal(postedVoucher({sync_status:'pending'}),false);
});
test('dashboard, cold and cached Sales, bills, monthly and purchase reports agree',async()=>{
    const db=database();
    const types=await loadFamilies(db,'A');
    const recentVouchers=vouchers.filter(v=>v.voucher_date>=start).map(types.classify);
    const expected={count:3,total:6};
    assert.deepEqual(salesFigures(recentVouchers),expected);
    const client={getQueryState:()=>({dataUpdatedAt:Date.now(),data:{recentVouchers}})};
    const {posted}=salesQueries(client,db,'user','A','FY 2026-27',start,end);
    for(const list of [posted.initialData(),await posted.queryFn()]){
        assert.equal(list.length,3);
        assert.deepEqual(salesFigures(list),expected);
    }
    const sales=await loadTrade(db,'A',start,end,'Sales');
    assert.equal(tradeReport(sales,'sales-bills').length,3);
    assert.equal(tradeReport(sales,'sales-month')[0].value,6);
    const purchases=await loadTrade(db,'A',start,end,'Purchase');
    assert.deepEqual(purchases.map(r=>r.voucher_type),['Local buys']);
});
