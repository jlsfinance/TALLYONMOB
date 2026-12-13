import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceScope, readInvoiceLines, invoiceStockLookup} from '../src/lib/invoiceLoading.mjs';

function database(respond) {
    const calls = [];
    return {calls, from(table) {
        const call = {table, filters:{}};
        const builder = {
            select() {return this;}, order() {return this;}, limit() {return this;},
            eq(key, val) {call.filters[key] = val; return this;},
            in(key, val) {call.filters[key] = val; return this;},
            ilike(key, val) {call.pattern = val; return this;},
            then(resolve, reject) {
                calls.push(call);
                Promise.resolve().then(()=>respond(call)).then(resolve,reject);
            }
        };
        return builder;
    }};
}
const voucher = {company_id:'A',id:'row1',voucher_id:'alternate1'};

for(const voucher_type of ['Receipt','Payment']) test(voucher_type+' loads ledgers without inventory',async()=>{
    const db=database(()=>({data:[{amount:10000}]}));
    const result=await readInvoiceLines(db,{...voucher,voucher_type},voucher.id);
    assert.deepEqual(result.ledgerEntries,[{amount:10000}]);
    assert.deepEqual(result.stockEntries,[]);
    assert.deepEqual(db.calls,[{table:'voucher_ledger_entries',filters:{
        company_id:'A',is_deleted:false,voucher_id:['row1','alternate1']
    }}]);
});

for(const voucher_type of ['Sales','Purchase','Receipt Note']) test(voucher_type+' only reads referenced stock names',async()=>{
    const db=database(({table,filters})=>{
        if(table==='voucher_stock_entries') return {data:[{stock_item_name:'Boot (6*9)'},{item_name:'Boot (6*9)'},{item_label:'Pair'}]};
        if(table==='stock_items') {
            assert.equal(filters.company_id,'A');
            assert.deepEqual(filters.name,['Boot (6*9)','Pair']);
            return {data:filters.name.map(name=>({name,hsn_code:'6403',unit:'PAIR',gst_rate:12}))};
        }
        return {data:[]};
    });
    const lines=await readInvoiceLines(db,{...voucher,voucher_type},voucher.id);
    const lookup=await invoiceStockLookup(db,'A',lines.stockEntries);
    assert.equal(db.calls.length,3);
    assert.equal(lookup['boot (6*9)'].hsn_code,'6403');
    assert.equal(lookup.Pair.gst_rate,12);
});

test('No master request for empty inventory or unnamed rows', async()=>{
    const db=database(()=>assert.fail('unexpected request'));
    assert.deepEqual(Object.keys(await invoiceStockLookup(db,'A',[{}])),[]);
});
test('Name fallback tolerates case and whitespace but rejects unrelated items',async()=>{
    const db=database(call=>({data:call.pattern?[{name:'NEW BLUE BOOT'},{name:'NEW   BOOT',unit:'pair'}]:[]}));
    const lookup=await invoiceStockLookup(db,'A',[{StockItemName:'New Boot'}]);
    assert.equal(lookup['new boot'].unit,'pair');
    assert.equal(lookup['new blue boot'],undefined);
});
test('Large invoice uses bounded filters and literal names for quotes',async()=>{
    const names=Array.from({length:120},(_,i)=>'Item '+i).concat(['Steel 12" (wide)','A,B']);
    const db=database(({filters})=>{
        const group=[].concat(filters.name);
        assert.ok(group.length<=50);
        if(group.includes(names[120])) assert.equal(typeof filters.name,'string');
        return {data:group.map(name=>({name}))};
    });
    const lookup=await invoiceStockLookup(db,'A',names.map(item_name=>({item_name})));
    for(const name of names) assert.equal(lookup[name].name,name);
    assert.ok(db.calls.length<10);
});
test('Failures are not treated as empty or exportable invoices',async()=>{
    const db=database(()=>({error:new Error('offline')}));
    await assert.rejects(readInvoiceLines(db,{...voucher,voucher_type:'Payment'},voucher.id),/offline/);
    await assert.rejects(invoiceStockLookup(db,'A',[{item_name:'Boot'}]),/offline/);
});
test('Cache keys separate companies, users and invoice IDs',()=>{
    const keys=[['u','c','1'],['u','c','2'],['v','c','1'],['u','d','1']];
    assert.equal(new Set(keys.map(k=>JSON.stringify(invoiceScope(...k)))).size,4);
});
