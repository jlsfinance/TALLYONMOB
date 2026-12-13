import test from 'node:test';
import assert from 'node:assert/strict';
import { createDayBookPdf } from '../src/lib/dayBookPdf.mjs';
import { customerActivity, inactiveItems, reportPages } from '../src/lib/inactiveReports.mjs';

test('day book PDF paginates and excludes cancelled receipts from totals', () => {
    const rows = Array.from({length:130},(_,i)=>({
        vch_date:'2026-12-01',vch_type:'Receipt',vch_number:String(i),party_name:'Example',
        narration:'Receipt reference '+i,total_amount:10.01,is_cancelled:i===0,
    }));
    const doc = createDayBookPdf({company:'Demo',from:'2026-12-01',to:'2026-12-01',tab:'Receipt',rows});
    const pdf = doc.output();
    assert.ok(pdf.startsWith('%PDF-'));
    assert.ok(doc.getNumberOfPages()>1);
    assert.ok(pdf.includes('1,291.29'));
    assert.ok(pdf.includes('Receipt reference 129'));
    assert.ok(pdf.includes('Cancelled'));
});

test('only active debtor masters, 30 day boundary, receipt activity without double counting sales', () => {
    const groups=[{name:'Town',parent_group:'Zone'},{name:'Zone',parent_group:'Sundry Debtors'}];
    const ledgers=[{name:'Alpha Ltd',parent:'Town'},{name:'New',parent:'Town'},
        {name:'Supplier',parent:'Sundry Creditors'},{name:'Gone',parent:'Town',is_deleted:true}];
    const vouchers = ['Sales','Receipt'].map((voucher_type,i)=>({party_name:' ALPHA  LTD ',voucher_type,
        voucher_date:i?'2026-11-13':'2026-11-01',grand_total:230}));
    const result=customerActivity(ledgers,groups,[...vouchers,...['is_optional','is_cancelled','is_deleted'].map(flag=>({
        ...vouchers[0],voucher_date:'2026-12-10',[flag]:true})),{...vouchers[0],voucher_date:'2027-01-01'}],'2026-12-13');
    assert.equal(result.length,2);
    assert.equal(result[0].daysSinceLastTransaction,30);
    assert.equal(result[0].totalTransactions,2);
    assert.equal(result[0].totalValue,230);
    assert.equal(result[1].lastTransactionDate,null);
});
test('inactive stock retains group and units and skips sold and deleted masters',()=>{
    const items=[{name:'Alpha'}, {name:'Beta',stock_group:'Glass',unit:'pcs',current_stock:2.5},
        {name:'Gone',is_deleted:true}];
    assert.deepEqual(inactiveItems(items,[{voucher_stock_entries:[{stock_item_name:' ALPHA '},{stock_item_name:'Beta',is_deleted:true}]}]),
        [{label:'Beta',sub:'Glass',unit:'pcs',value:2.5}]);
});
test('report pages cover all records under a lower server cap and reject incomplete responses',async()=>{
    const rows=Array.from({length:5138},(_,i)=>i);
    const query=count=>first=>({range:(start,end)=>({data:rows.slice(start,Math.min(start+500,end+1)),count:first?count:null})});
    assert.deepEqual(await reportPages(query(rows.length)),rows);
    await assert.rejects(reportPages(query(rows.length+1)),/changed/);
});

test('duplicate stock names with conflicting quantities are flagged instead of choosing one',()=>{
    const result = inactiveItems([{name:'Box',current_stock:20},{name:' BOX ',current_stock:3}],[]);
    assert.equal(result.length,1);
    assert.equal(result[0].conflict,true);
    assert.equal(result[0].value,null);
});
