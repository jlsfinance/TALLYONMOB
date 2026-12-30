// Run from tally-web-dashboard with Chromium, playwright-core and PGlite.
// Disposable fixtures only. Block every real request.
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pendingLabel} from '../src/lib/pendingSale.mjs';
import {buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const pg=new PGlite();
const sql=readFileSync('../supabase/tests/invoice_series.sql','utf8').replace(/^\\ir (.*)$/gm,(_,path)=>readFileSync('../supabase/tests/'+path,'utf8'));
await pg.exec(sql);
const hsn=process.env.TEST_HSN ?? '69072100';
const route=process.env.COMMON_SALES;
const fixture=`
export const useAuth=()=>({user:{id:'mock'},selectedCompany:{id:'A',name:'Demo Seller',state:'Uttar Pradesh'},can:()=>true});
export const ledgerApi={listGroupHierarchy:async()=>({data:[{name:'Exports',parent_group:'Sales Accounts'}]}),list:async()=>({data:[]})},stockApi=ledgerApi;
export const supabase={
 auth:{getSession:async()=>({data:{session:null}})},
 from(table){if(table==='invoice_field_preferences')return {
    select(){return this},eq(){return this},
    maybeSingle:async()=>({data:JSON.parse(sessionStorage.getItem('mockFields')||'null')}),
    upsert:async row=>{sessionStorage.setItem('mockFields',JSON.stringify(row));return {error:null}}
 };return {select(cols){this.history=cols?.includes('!inner');return this},eq(key,value){this[key]=value;return this},in(){return this},order(){return this},lte(){return this},
    not(){return this},limit(){return this},ilike(){return this},
    abortSignal:async()=>({data:[1,2,3].map(id=>table==='vouchers'?{id,total_amount:145}:
        {voucher_id:id,ledger_name:'ROUND OFF',amount:0.23,is_debit:id===1})}),
    range(){if(this.history) return {abortSignal:async()=>({data:this['voucher_stock_entries.stock_item_name']==='Test Widget' &&
        this.company_id==='A' ? ['99','100'].map(master_id=>({master_id,voucher_date:'2026-12-23',
        voucher_stock_entries:[{mrp:master_id==='100'?'429':'375'}]})):[]})};
        return this.otherRows()},
    otherRows:async()=>({data:table==='pending_transactions'?await window.masters():
    table==='ledgers'?[{id:'1',name:'Local Sales',parent:'Sales Accounts'},{id:'2',name:'Export Sales',parent:'Exports'},
        {id:'3',name:'Mock Debtor',parent:'Sundry Debtors',address:'Buyer Street',state:'Uttar Pradesh'},
        {id:'6',name:'Delivery Branch',parent:'Sundry Creditors',
         tally_party_details:{gstin:'07ABCDE1234F1Z5',mailing_name:'Warehouse',address:'Depot Street',state:'Delhi',pincode:110001,country:'India'}},
        {id:'7',name:'Handling A',parent:'Indirect Incomes'},{id:'8',name:'Rebate B',parent:'Indirect Expenses'},{id:'9',name:'Transport C',parent:'Indirect Expenses'},
        {id:'4',name:'Other',parent:'Purchase Accounts'}]:
    table==='stock_items'?[{id:'5',name:'Test Widget',hsn_code:${JSON.stringify(hsn)},unit:'PC',gst_rate:${process.env.DESKTOP==='1'?5:18},raw_data:{mrp_rate:389,allow_mrp_modification:true}}]:[]})}},
 rpc(name,args){if(name==='invoice_series_options')return {range:async(start,end)=>({data:(await window.options(args.p_party)).slice(start,end+1)})};return window.queueBill(args.p_invoice)}
};
export const pendingTransactionApi={
 createParty:(id,data)=>window.create('LEDGER_CREATE',data),
 createStockItem:(id,data)=>window.create('STOCK_ITEM_CREATE',data)
};`;
const bundle=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import {QueryClientProvider,QueryClient} from '@tanstack/react-query';
 import Invoice from './src/pages/CreateInvoicePage';
 import Voucher from './src/pages/CreateVoucherPage';
 const Page=location.hash==='#voucher'||${!!route}?Voucher:Invoice;
 import {Toaster} from 'react-hot-toast';
 createRoot(document.querySelector('main')).render(<MemoryRouter initialEntries={[${JSON.stringify(route || '')} || (location.hash==='#voucher'?'/create-voucher?type=Sales':'/create-invoice')]}><QueryClientProvider client={new QueryClient()}><Toaster/><Page/></QueryClientProvider></MemoryRouter>);
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/\/(AuthContext|insforge|supabase)$/},()=>({path:'mock',namespace:'stub'}));
 b.onResolve({filter:/\/QueuedVoucherShare$/},()=>({path:'share',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},({path})=>({contents:path==='mock'?fixture:"export default ()=> 'Invoice saved';"}));
}}],jsx:'automatic',bundle:true,write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
// Run again with DESKTOP=1 to reverse the manual and ledger-based delivery cases.
const desktop=process.env.DESKTOP==='1';
const page=await browser.newPage({viewport:desktop?{width:1366,height:900}:{width:375,height:812}});
page.setDefaultTimeout(route?5500:30000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
await page.route('**/*',r=>r.request().url()==='https://mock.invalid/'?r.fulfill({contentType:'text/html',body:'<main></main>'}):r.abort());
const rows=async(q,args=[])=>(await pg.query(q,args)).rows;
await page.exposeFunction('masters',()=>rows("select * from pending_transactions where company_id='A' and status='pending' and transaction_type in ('LEDGER_CREATE','STOCK_ITEM_CREATE')"));
await page.exposeFunction('create',async(type,data)=>({data:(await rows("insert into pending_transactions(company_id,status,transaction_type,voucher_data) values('A','pending',$1,$2) returning *",[type,data]))[0]}));
await page.exposeFunction('options',party=>rows("select * from invoice_series_options('A','2026-12-24',$1)",[party]));
let id;
await page.exposeFunction('queueBill',async v=>{
 try {id=(await rows("select queue_series_invoice('A',$1) id",[{...v,voucher_date:'2026-12-24'}]))[0].id;return {data:id}}
 catch(e){return {error:{code:e.code}}}
});
try {
 await page.goto('https://mock.invalid/');
 await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
 const documents = {
  eway_bill_number:'123456789012', eway_bill_date:'2026-12-24', eway_doc_type:'Tax Invoice',
  eway_sub_type:'Supply', eway_distance_km:'135', eway_transport_mode:desktop?'2 - Rail':'1 - Road',
  eway_transporter_name:'A & B', eway_transporter_id:'08ABCDE1234F1Z5', eway_doc_no:'TR-51',
  eway_doc_date:'2026-12-23', eway_vehicle_number:'RJ14AB1234', eway_vehicle_type:desktop?'O - Over Dimensional Cargo':'R - Regular',
  eway_consignor_place:'Jaipur', eway_consignor_pincode:'302022', eway_consignee_place:'Ajmer',
  eway_consignee_pincode:'305001', irn:'a'.repeat(64), irn_ack_no:'123456789012345', irn_ack_date:'2026-12-24'
 };
 const fillDocuments=async()=>{
  await click('E-Way Bill & Transport Details');
  await click('e-Invoice Details');
  for(const [key,value] of Object.entries(documents)) {
   const field=page.locator('[name="'+key+'"]');
   if(['eway_doc_type','eway_sub_type'].includes(key)){
    assert.equal(await field.isEditable(),false);
    assert.equal(await field.inputValue(),value);
   } else if(['eway_transport_mode','eway_vehicle_type'].includes(key)){
    const options=key==='eway_vehicle_type'?['R - Regular','O - Over Dimensional Cargo']:['1 - Road','2 - Rail','3 - Air','4 - Ship'];
    assert.deepEqual(await field.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['',...options]);
    await field.selectOption(value);
   } else await field.fill(value);
  }
 };
 const checkDocuments=data=>{
  for(const [key,value] of Object.entries(documents)){
   assert.equal(data[key],value,key);
   assert.equal(data.tally_invoice_details[key],value,key);
  }
 };
 const click=async text=>page.getByText(text,{exact:true}).first().click();
 const ledger=page.getByLabel('Sales Ledger',{exact:true});
 if(route==='/create-voucher') await click('Sales');
 await ledger.waitFor();
 assert.deepEqual(await ledger.locator('option').allTextContents(),['Select sales ledger','Local Sales','Export Sales']);
 assert.equal(await ledger.inputValue(),'');
 await ledger.selectOption('Export Sales');
 await click('+ Create new party');
 await page.getByPlaceholder(/Sharma Hardware/).fill('Mock Buyer');
 await page.getByPlaceholder(/Street Address/).fill('Billing Avenue');
 await page.getByPlaceholder('e.g. Rajasthan').fill('Uttar Pradesh');
 await click('Save & use in invoice');
 if (route) {
    await click('Add Item');
    await click('+ Create new item');
    await page.locator('#item-name').fill('RTA');
    await page.getByLabel('GST Applicable').check();
    await page.locator('#item-hsn').fill('11000');
    await page.locator('#item-unit').fill('pcs');
    await page.locator('#item-gst-rate').fill('5');
    await click('Save & use in invoice');
    assert.equal(await page.getByPlaceholder('HSN',{exact:true}).inputValue(),'11000');
    await page.getByText('Rate',{exact:true}).locator('..').locator('input').fill('1000');
    for (const [input,expected] of [[page.getByLabel('GST percentage for item 1'),'5'],[page.getByPlaceholder('HSN',{exact:true}),'11000'],[page.getByPlaceholder('pcs',{exact:true}),'pcs']]) {
        assert.equal(await input.isEditable(),false);
        assert.equal(await input.inputValue(),expected);
    }
    for (const [i,name] of ['Handling A','Rebate B','Transport C'].entries()) {
        await click('+ Add additional ledger');
        const row=page.locator('fieldset').filter({hasText:'Remove ledger'}).nth(i);
        await row.getByPlaceholder('Search Tally ledgers').fill(name);
        if(i===1) await row.getByLabel('Effect').selectOption('minus');
        if(i===2) await row.getByLabel('Calculate as').selectOption('percent');
        await row.locator('input[type=number]').first().fill(['100','20','5'][i]);
        if(!i) await row.getByLabel('GST %').fill('18');
    }
    await page.getByLabel('Sales voucher type',{exact:true}).selectOption('B2B');
    await click('Save');

    await page.getByText('Invoice saved').waitFor();
    const v=(await rows('select voucher_data from pending_transactions where id=$1',[id]))[0].voucher_data;
    assert.equal(v.master_dependencies.length,2);
    assert.equal(v.grand_total,1198);
    assert.equal(v.cgst_amount,34);
    assert.equal(v.sgst_amount,34);
    const {doc}=await buildQueuedPdf(v,{name:'Demo'},'Pending',{invoice:{style:'classic',hidden:[]}});
    for(const txt of ['11000','Handling A','Rebate B','Transport C']) assert.ok(doc.internal.pages.flat().join(' ').includes(txt),txt);
    console.log('PASS',route,v.grand_total);
 } else {
 const details=page.getByRole('region',{name:'Sales invoice details'});
 const kind=details.getByLabel('Sales voucher type',{exact:true});
 const series=details.getByLabel('Invoice series',{exact:true});
 const number=details.getByLabel('Invoice number',{exact:true});
 const switchSeries=async expected=>{
    await kind.waitFor();
    const names=await kind.locator('option').allTextContents();
    for(const name of ['Sales','B2B','B2C','Showroom East']) assert.ok(names.includes(name),JSON.stringify(names));
    for(const name of ['Other company','Inactive','Supplier']) assert.ok(!names.includes(name));
    for(const [name,next] of [['B2B','B2B/0100'],['B2C','POS-022'],['Showroom East','E/002']]){
        await kind.selectOption(name);
        assert.equal(await number.inputValue(),next);
        assert.equal(await number.isDisabled(),name!=='B2C');
    }
    await kind.selectOption('Wholesale');
    await series.selectOption({label:'Branch 25 · WH/#/26-27'});
    const other=await series.locator('option').evaluateAll(options=>options.find(o=>o.value && !o.selected)?.value);
    assert.ok(other);
    await series.selectOption(other);
    assert.notEqual(await number.inputValue(),expected);
    await series.selectOption({label:'Branch 25 · WH/#/26-27'});
    assert.equal(await number.inputValue(),expected);
 };
 await switchSeries('WH/0027/26-27');
 await page.getByText('Ship To · Same as Billing').click();
 const ship=page.getByRole('group',{name:'Ship To'});
 const chooseDelivery=async()=>{
    const billing=page.getByRole('group',{name:'Bill To'});
    const snapshot=async()=>[await billing.getByLabel('Address').inputValue(),await billing.getByLabel('Name').inputValue(),
        await ledger.inputValue(),await number.inputValue(),await series.inputValue(),await page.getByLabel('Place of supply (GST)').inputValue()];
    const before=await snapshot();
    await click('Select Ledger');
    assert.equal(await ship.getByRole('button',{name:/Local Sales|Export Sales|Other/}).count(),0);
    const search=ship.getByLabel('Search delivery ledgers');
    await search.fill('nonexistent');
    await ship.getByText(/No matching ledger/).waitFor();
    await search.fill('07abcde');
    await ship.getByRole('button',{name:/Delivery Branch/}).click();
    for(const [label,value] of Object.entries({Name:'Warehouse',Address:'Depot Street',GSTIN:'07ABCDE1234F1Z5',
        State:'Delhi','PIN code':'110001',Country:'India'})){
        assert.equal(await ship.getByLabel(label,{exact:true}).inputValue(),value);
    }
    await click('Ship To · Same as Billing');
    assert.equal(await ship.count(),0);
    await click('Ship To · Same as Billing');
    assert.equal(await ship.getByLabel('Address').inputValue(),'Depot Street');
    assert.deepEqual(await snapshot(),before);
 };
 await chooseDelivery();
 if(!desktop){
     await click('Clear & enter manually');
     for(const field of ['Name','Address','GSTIN','State','PIN code']) assert.equal(await ship.getByLabel(field).inputValue(),'');
     await ship.getByLabel('Name').fill('Test depot');
     await ship.getByLabel('Address').fill('Depot Street');
     await ship.getByLabel('State').fill('Delhi');
 }
 await click('+ Add New Item');
 await page.getByPlaceholder('Search stock product...').fill('Test Widget');
 await page.locator('.sync-search-options').getByRole('button',{name:/Test Widget/}).click();
 await page.getByText(/Last sale/).waitFor();
 assert.equal(await page.getByLabel('MRP',{exact:true}).inputValue(),'429');
 assert.equal(await page.getByPlaceholder('HSN',{exact:true}).inputValue(),hsn);
 await page.getByRole('button',{name:'Search stock product...',exact:true}).click();
 await page.getByPlaceholder('Search stock product...').fill('Mock item');
 await click('Add New');
 await page.getByRole('button',{name:/MRP, Opening Stock/}).click();
 if(hsn) {
    await page.getByLabel('GST Applicable').check();
    await page.locator('#item-hsn').fill(hsn);
 }
 await page.locator('#item-mrp').fill('399');
 await page.getByLabel('Allow MRP modification in voucher').check();
 await click('Save & use in invoice');
 assert.equal(await page.getByPlaceholder('HSN',{exact:true}).inputValue(),hsn);
 const mrp=page.getByLabel('MRP',{exact:true});
 assert.equal(await mrp.inputValue(),'399');
 await mrp.fill(desktop?'480':'379');
 await page.getByText('Rate (₹)',{exact:true}).locator('..').locator('input').fill(desktop?'93.38':'200');
 if(desktop){
    await page.getByText('Discount Value',{exact:true}).locator('..').locator('input').fill('33');
    assert.equal(await page.getByText('Rate (\u20b9)',{exact:true}).locator('..').locator('input').inputValue(),'321.60');
    await page.getByText('GST Rate (%)',{exact:true}).locator('..').locator('input').fill('5');
 }
 await click('Save & Done');
 assert.equal(await ledger.inputValue(),'Export Sales');
 assert.equal(await number.inputValue(),'WH/0027/26-27');
 assert.equal(await ship.getByLabel('Address').inputValue(),'Depot Street');
 await page.locator('.invoice-field-bar button').first().click();
 await page.getByRole('dialog',{name:'Invoice fields'}).getByText('Required only').click();
 await page.getByRole('dialog',{name:'Invoice fields'}).getByText('Done').click();
 assert.ok(await ship.getByLabel('Address').isVisible());
 assert.ok(await ship.getByLabel('State').isVisible());
 assert.ok(!await ship.getByLabel('GSTIN').isVisible());
 await page.locator('.invoice-field-bar').getByText('Show all').click();
 await fillDocuments();
 assert.ok(await page.getByLabel(/Auto round/).isChecked());
 const checkDiscount=async()=>{
    const discount=page.getByLabel('Bill discount (%)',{exact:true});
    assert.equal(await discount.locator('..').locator('select').count(),0);
    if(desktop){
        await discount.fill('4.76');
        assert.ok(await discount.locator('..').getByText('-\u20b916.07',{exact:true}).isVisible());
        return;
    }
    await discount.fill('5');
    assert.ok(await discount.locator('..').getByText('-\u20b911.80',{exact:true}).isVisible());
    await discount.fill('101');
    assert.ok(await page.getByText('Max 100%',{exact:true}).isVisible());
    await discount.fill('-3.19');
    assert.equal(await discount.inputValue(),'3.19');
    assert.ok(await discount.locator('..').getByText('-\u20b97.53',{exact:true}).isVisible());
 };
 await checkDiscount();
 await page.locator('.entry-save').getByRole('button',{name:'Save Invoice'}).click();
 await page.getByText('Invoice saved').waitFor();
 const bill=(await rows('select voucher_data from pending_transactions where id=$1',[id]))[0].voucher_data;
 checkDocuments(bill);
 assert.equal(bill.consignee_gstin,desktop?'07ABCDE1234F1Z5':'');
 assert.equal(bill.consignee_name,desktop?'Warehouse':'Test depot');
 assert.equal(bill.party_ledger_name,'Mock Buyer');
 assert.equal(bill.sales_ledger,'Export Sales');
 assert.equal(bill.master_dependencies.length,2);
 // SQL fixture has already reserved 0026 in the queue.
 assert.equal(bill.voucher_number,'WH/0027/26-27');
 assert.equal(bill.voucher_number_series,'Branch 25');
 assert.equal(bill.party_address,'Billing Avenue');
 assert.equal(bill.consignee_address,'Depot Street');
 assert.equal(bill.items[0].stock_item_name,'Mock item');
 assert.equal(bill.items[0].mrp_rate,desktop?480:379);
 assert.equal(bill.items[0].mrp_modified,true);
 assert.equal(bill.items[0].rate,desktop?321.60:200);
 assert.equal(bill.cgst_amount,bill.sgst_amount);
 assert.equal(bill.grand_total,desktop?322:228);
 assert.equal(bill.discount_type,'PERCENTAGE');
 assert.equal(bill.discount_value,desktop?4.76:3.19);
 assert.equal(bill.discount_amount,desktop?16.07:7.53);
 assert.equal(bill.round_off,desktop?0.39:-0.47);
 assert.equal(bill.round_off_ledger,'ROUND OFF');
 assert.equal(bill.cgst_amount,desktop?8.04:18);
 const {doc}=await buildQueuedPdf(bill,{name:'Test seller',address:'Seller Lane'},'Pending queue',{invoice:{style:'classic',hidden:[]}});
 const content=doc.internal.pages.flat().join(' ');

 for(const s of [desktop?'-16.07':'-7.53',desktop?'322.00':'228.00','Mock Buyer','Billing Avenue','Depot Street','Seller Lane','Mock item','WH/0027/26-27']) assert.ok(content.includes(s),s);
 assert.equal(bill.items[0].hsn_code || '',hsn);
 if(hsn) assert.ok(content.includes(hsn),'Quick invoice PDF HSN');
 console.log('Quick PASS',hsn || 'blank');
 const claim=()=>rows("update pending_transactions set status='processing' where id=$1 and status='pending' returning id",[id]);
 assert.equal((await claim()).length,0);
 await rows("update pending_transactions set status='synced' where id=$1",[bill.master_dependencies[0]]);
 await rows("update pending_transactions set status='failed' where id=$1",[bill.master_dependencies[1]]);
 assert.equal((await claim()).length,0);
 await rows("update pending_transactions set status='synced' where id=$1",[bill.master_dependencies[1]]);
 assert.equal((await claim()).length,1);
 assert.equal((await claim()).length,0);
 await page.reload();
 await page.evaluate(()=>location.hash='voucher');
 await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
 await ledger.waitFor();
 for(const type of ['Purchase','Receipt','Payment','Contra','Journal','Debit Note','Credit Note']){
    await click(type);
    assert.equal(await page.getByLabel('Voucher No.',{exact:true}).count(),1);
    assert.equal(await ledger.count(),0);
    assert.equal(await page.getByText('Ship To · Same as Billing').count(),0);
 }
 await click('Sales');
 await page.locator('.invoice-field-bar').getByText('Show all temporarily').click();
 await page.getByRole('button',{name:'Party Name'}).click();
 await page.getByRole('button',{name:/Mock Debtor/}).click();
 await switchSeries('WH/0028/26-27');
 assert.equal(await page.getByLabel('Invoice number',{exact:true}).inputValue(),'WH/0028/26-27');
 assert.equal(await ledger.inputValue(),'');
 await page.getByText('Ship To · Same as Billing').click();
 await chooseDelivery();
 if(desktop){
    await click('Clear & enter manually');
    await ship.getByLabel('Name').fill('Warehouse');
    await ship.getByLabel('State').fill('Delhi');
 }
 await ship.getByLabel('Address').fill('Second depot');
 await page.locator('.invoice-field-bar button').first().click();
 await page.getByRole('dialog',{name:'Invoice fields'}).getByText('Required only').click();
 await page.getByRole('dialog',{name:'Invoice fields'}).getByText('Done').click();
 assert.ok(await ship.getByLabel('Address').isVisible());
 assert.ok(await ship.getByLabel('State').isVisible());
 assert.ok(!await ship.getByLabel('GSTIN').isVisible());
 await page.locator('.invoice-field-bar').getByText('Show all').click();
 await fillDocuments();
 await click('Add Item');
 await page.getByRole('button',{name:'Item 1',exact:true}).click();
 await page.getByRole('button',{name:/Test Widget/}).click();
 await page.getByText(/Last sale/).waitFor();
 assert.equal(await page.getByPlaceholder('HSN',{exact:true}).inputValue(),hsn);
 assert.equal(await mrp.inputValue(),'429');
 assert.equal(await mrp.isEditable(),true);
 if(desktop) await mrp.fill('480');
 await page.getByText('Rate',{exact:true}).locator('..').locator('input').fill(desktop?'93.38':'200');
 if(desktop){
    await page.getByLabel('Discount for item 1',{exact:true}).fill('33');
    assert.equal(await page.getByText('Rate',{exact:true}).locator('..').locator('input').inputValue(),'321.60');
    assert.equal(await page.getByLabel('GST percentage for item 1').isEditable(),false);
 }
 await checkDiscount();
 await click('Save');
 await page.getByText('Select a sales ledger from synced accounts.').waitFor();
 await ledger.selectOption('Local Sales');
 await ship.getByLabel('PIN code').fill('123');
 await click('Save');
 await page.getByText('Enter a six-digit PIN code.').waitFor();
 await ship.getByLabel('PIN code').fill('110001');
 await number.fill('WH/0027/26-27');
 await click('Save');
 await page.getByText(/Number or series unavailable/).waitFor();
 await page.waitForFunction(()=>document.querySelector('input[placeholder="Enter number"]')?.value==='WH/0028/26-27');
 assert.equal(await ledger.inputValue(),'Local Sales');
 await click('Save');
 await page.getByText('Invoice saved').waitFor();
 const voucher=(await rows('select voucher_data from pending_transactions where id=$1',[id]))[0].voucher_data;
 checkDocuments(voucher);
 assert.equal(voucher.stock_entries[0].mrp_rate,desktop?480:429);
 assert.equal(voucher.stock_entries[0].mrp_modified,true);
 assert.equal(voucher.stock_entries[0].rate,desktop?321.60:200);
 for(const key of ['cgst_amount','sgst_amount','grand_total','taxable_amount','discount_type','discount_value','discount_amount','round_off','round_off_ledger'])
    assert.equal(voucher[key],bill[key],key);
 assert.equal(voucher.party_ledger_name,'Mock Debtor');
 assert.equal(voucher.consignee_gstin,desktop?'':'07ABCDE1234F1Z5');
 assert.equal(voucher.consignee_pincode,'110001');
 assert.equal(voucher.consignee_state,'Delhi');
 assert.equal(voucher.consignee_country,'India');
 assert.equal(voucher.tally_invoice_details.consignee_address,'Second depot');
 assert.equal(voucher.sales_ledger,'Local Sales');
 assert.equal(voucher.voucher_type_name,'Wholesale');
 assert.equal(voucher.voucher_number_series,'Branch 25');
 assert.equal(voucher.voucher_number,'WH/0028/26-27');
 assert.equal(voucher.party_address,'Buyer Street');
 assert.equal(voucher.consignee_address,'Second depot');
 assert.equal(voucher.tally_invoice_details.consignee_name,'Warehouse');
 const pdf=await buildQueuedPdf(voucher,{name:'Test seller',address:'Seller Lane'},'Pending queue',{invoice:{style:'classic',hidden:[]}});
 const text=pdf.doc.internal.pages.flat().join(' ');
 for(const s of [desktop?'-16.07':'-7.53',desktop?'322.00':'228.00','Mock Debtor','Buyer Street','Second depot','Test Widget','WH/0028/26-27']) assert.ok(text.includes(s),s);
 assert.equal(voucher.stock_entries[0].hsn_code || '',hsn);
 if(hsn) assert.ok(text.includes(hsn),'Sales voucher PDF HSN');
 console.log('Sales PASS',hsn || 'blank');
 for (const saved of [bill,voucher]) {
    if(desktop){
        const line=(saved.items || saved.stock_entries)[0];
        assert.equal(line.taxable_amount,321.60);
        assert.equal(line.discount_amount,0);
        assert.equal(line.mrp_discount_value,33);
    }
    const pending=await buildQueuedPdf(saved,{name:'Test seller'},pendingLabel,{invoice:{style:'classic',hidden:[]}});
    const pageText=pending.doc.internal.pages.flat().join(' ');
    assert.ok(pageText.includes(desktop?'(480.00)':saved===bill?'(379.00)':'(429.00)'));
    for (const value of desktop?['(-16.07)','(0.39)','(Rs. 322.00)','(8.04)']:['(-7.53)','(-0.47)','(Rs. 228.00)']) assert.ok(pageText.includes(value),value);
 }
 console.log('PASS Create Voucher → Sales, ledger selection, consecutive numbers, addresses, PDF and non-sales controls');
 assert.deepEqual(errors,[]);
 console.log(desktop?'Desktop':'Mobile','PASS Create Invoice, PostgreSQL, queued PDF, blocked sync, retry and single claim');
 }
} catch(e){ console.log(errors,(await page.locator('body').innerText({timeout:2000}).catch(()=>'')).slice(-900));throw e; }
finally {await browser.close();await pg.close()}
