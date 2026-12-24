import test from 'node:test';
import assert from 'node:assert/strict';
import {contactFor,saleFields,invoiceContacts,dependencyIds,mergeMasters,sellerAddress,pendingMasters} from '../src/lib/invoiceEntry.mjs';
import {buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';
const party={id:'a',transaction_type:'LEDGER_CREATE',status:'pending',voucher_data:{name:'Test Buyer',address:'Billing Road',state:'Test State'}};
const item={id:'b',transaction_type:'STOCK_ITEM_CREATE',status:'processing',voucher_data:{name:'Tile',rate:100,unit:'Box',gst_rate:18}};
test('load queued masters by company and combine without duplicate names',async()=>{
    const db={from(name){
        assert.equal(name,'pending_transactions');
        return {select(){return this},eq(k,v){assert.equal(k,'company_id');assert.equal(v,'test');return this},
            in(){return this},order(){return this},range(){return {data:[party,item]}}};
    }};
    const q=await pendingMasters(db,'test');
    const buyer=mergeMasters([],q,true)[0];
    const stock=mergeMasters([],q,false);
    assert.equal(stock.length,1);
    assert.equal(stock[0].gst_rate,18);
    assert.equal(stock[0].unit,'Box');
    assert.deepEqual(dependencyIds(buyer,[{productId:'pending:b'},{productId:'pending:b'}],stock),['a','b']);
    assert.deepEqual(mergeMasters([{name:' tile '}],q,false),[{name:' tile '}]);
    assert.equal(mergeMasters([], [{...item,status:'failed'}],false)[0].pendingStatus,'failed');
});
test('same as billing follows changes without leaking previous delivery address',()=>{
    const buyer=contactFor(party.voucher_data);
    const dest={...buyer,address:'Warehouse'};
    const same=invoiceContacts(buyer,dest,true,'');
    assert.equal(same.consignee_address,buyer.address);
    assert.equal(same.place_of_supply,buyer.state);
    assert.equal(same.tally_invoice_details.consignee_address,buyer.address);
    assert.equal(invoiceContacts(buyer,dest,false,'Other state').place_of_supply,'Other state');
});
test('state-only seller address cannot mask a complete address',()=>{
    assert.equal(sellerAddress('Test State','Test State','Seller Avenue'),'Seller Avenue');
    assert.equal(sellerAddress('Test State','Test State'),'');
});
for(const kind of ['TAX INVOICE','RETAIL INVOICE'])test(kind+' pending PDF prints distinct buyer, delivery and seller',async()=>{
    const bill=contactFor(party.voucher_data);
    const ship={...bill,name:'Demo Branch',address:'Warehouse',pincode:'123456'};
    const v={voucher_type:kind,voucher_number:'TEST/001',voucher_date:'2026-12-15',grand_total:100,party_name:bill.name,
        items:[{stock_item_name:'Tile',rate:100,quantity:1,amount:100}],...invoiceContacts(bill,ship,false,'')};
    const {doc}=await buildQueuedPdf(v,{name:'Demo',address:'Seller Avenue\nDemo Town',state:'Test State'},
        'Pending queue',{invoice:{style:'classic',hidden:[]}});
    const text=doc.internal.pages.flat().join(' ');
    for(const s of ['Pending queue','Test Buyer','Demo Branch','Billing Road','Warehouse','123456','Seller Avenue','Demo Town',kind,'TEST/001'])
        assert.ok(text.includes(s),s);
});

test('sales entry preserves the chosen account, series and delivery independently of the buyer',()=>{
    const bill={...contactFor(),name:'Buyer',address:'Billing Road'};
    const ship={...contactFor(),name:'Depot',address:'Depot Road'};
    const input={party:'Buyer A',ledger:'Export Sales',series:{kind:'Wholesale',series:'West'},
        number:' WH/005 ',bill,ship,same:false,place:'Delhi'};
    const sale=saleFields(input);
    assert.equal(sale.party_ledger_name,'Buyer A');
    assert.equal(sale.sales_ledger,'Export Sales');
    assert.equal(sale.voucher_number_series,'West');
    assert.equal(sale.voucher_type_name,'Wholesale');
    assert.equal(sale.invoiceNumber,'WH/005');
    assert.equal(sale.voucher_number,sale.invoiceNumber);
    assert.equal(sale.party_address,'Billing Road');
    assert.equal(sale.consignee_address,'Depot Road');
    assert.equal(saleFields({...input,same:true}).consignee_address,'Billing Road');
});
