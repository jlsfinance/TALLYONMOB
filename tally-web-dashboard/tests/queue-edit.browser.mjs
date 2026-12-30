// Run from tally-web-dashboard with Chromium and playwright-core. No live data.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const fixture=`
const selectedCompany={id:'A',name:'Demo',state:'Uttar Pradesh'};
export const useAuth=()=>({selectedCompany,user:{id:'mock'},can:()=>true});
export const pendingTransactionApi={};
export const ledgerApi={listGroupHierarchy:async()=>({data:[{name:'Local accounts',parent_group:window.family+' Accounts'}]})};
const row={id:'1',company_id:'A',status:'pending',transaction_type:'RETAIL INVOICE',voucher_data:{
    syncora_series:'1',party_name:'Cash',voucher_date:'2026-12-25',voucher_type_name:'RETAIL INVOICE',
    sales_ledger:'Local',voucher_number:'RTL/26-27/00044',voucher_number_series:'Default',inventory_entries:[],items:[{stock_item_name:'Demo goods',mrp_rate:480,quantity:100,unit:'BAG',rate:300,gst_rate:18,taxable_amount:30000}],
    taxable_amount:30000,grand_total:30000,cgst_amount:2700,sgst_amount:2700}};
if (window.purchase) {
    row.transaction_type='Purchase';
    row.voucher_data={voucher_type_name:'Purchase', voucher_number:'PUR/1', purchase_ledger:'Supplier purchases',
        voucher_number_series:'Inbound', party_name:'Supplier', voucher_date:'2026-12-25',
        inventory_entries:[{stock_item_name:'Goods',quantity:1,unit:'Nos',rate:100,amount:100,gst_rate:0}]};
}
const posted=window.family && {id:'1',company_id:'A',voucher_type:'Local GST',voucher_number:'INV/1',
 guid:'original',voucher_date:'2026-12-25',party_name:'Demo',total_amount:100,
 tally_invoice_details:{item_ledgers:['Saved account'],voucher_number_series:'Main'},
 inventory_entries:[{stock_item_name:'Goods',quantity:1,unit:'Nos',rate:100,amount:100,gst_rate:18,hsn_code:'1234'}]};
export const supabase={rpc(){return {range:()=>({data:[
 {kind:'RETAIL INVOICE',prefix:'RTL/26-27/',series:'Default',next_number:'RTL/26-27/00045'},
 {kind:'TAX INVOICE',prefix:'TX/',series:'GST',next_number:'TX/0007',numbering:'Automatic'},
 {kind:'Sales',prefix:'',series:'Default',next_number:'0001'}
]})}},from(table){if(table==='invoice_field_preferences')return {
    select(){return this},eq(){return this},
    maybeSingle:async()=>({data:location.protocol==='about:'?window.fields:JSON.parse(sessionStorage.getItem('mockFields')||'null')}),
    upsert:async row=>{if(location.protocol==='about:'){window.fields=row;return {error:null}}sessionStorage.setItem('mockFields',JSON.stringify(row));return {error:null}}
 };return {
    select(){return this},eq(){return this},order(){return this},range(){return {data:table==='voucher_types'?[{name:'Local GST',parent:window.family,numbering_method:'Manual'}]:
        table==='ledgers'?[{id:'sub',name:'Local account',parent:'Local accounts'}]:[]}},
    ilike(){return this},in(){return this},limit(){return {data:[]}},
    insert([data]){window.saved=data;return {error:null}},
    update(data){window.saved=data;return this},single(){return {data:table==='pending_transactions'?row:table==='vouchers'?posted:null}}
}}};`;
const bundle=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter,Routes,Route} from 'react-router-dom';
 import {QueryClientProvider,QueryClient} from '@tanstack/react-query';
 import Page from './src/pages/EditVoucherPage';
 createRoot(document.querySelector('main')).render(<MemoryRouter initialEntries={['/edit-invoice/1']}><QueryClientProvider client={new QueryClient()}><Routes><Route path="/edit-invoice/:id" element={<Page/>}/></Routes></QueryClientProvider></MemoryRouter>);
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/\/(AuthContext|insforge|supabase)$/},()=>({path:'mock',namespace:'stub'}));
 b.onResolve({filter:/\/QueuedVoucherShare$/},()=>({path:'share',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},({path})=>({contents:path==='mock'?fixture:"export default ()=> null;"}));
}}],jsx:'automatic',bundle:true,write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
try {
 const page=await browser.newPage({viewport:{width:375,height:812}});
 page.setDefaultTimeout(15000);
 page.on('pageerror',console.error);
 await page.route('**/*',route=>route.abort());
 await page.setContent('<main class="dark"></main>');
 await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
 await page.locator('#line-items').waitFor();
 if(process.env.EDITOR_CSS) {
    await page.addStyleTag({path:process.env.EDITOR_CSS});
    for(const width of [320,375,390,430]) {
        await page.setViewportSize({width,height:812});
        const boxes=await page.locator('.voucher-basic input:not([type=checkbox])').evaluateAll(inputs=>inputs.map(el=>{
            const {left,right,height}=el.getBoundingClientRect();
            return [left,right,height];
        }));
        assert.ok(boxes.length>=5 && boxes.every(([l,r,h])=>l===boxes[0][0] && r===boxes[0][1] && r<width && h===46),JSON.stringify(boxes));
        if(width===375 && process.env.EDITOR_PREVIEW) await page.locator('.voucher-basic').screenshot({path:process.env.EDITOR_PREVIEW});
    }
 }
 assert.match(await page.locator('#line-items').innerText(),/35400/);
 const kind=page.getByLabel('Sales voucher type');
 const number=page.getByPlaceholder('Enter number');
 assert.ok(await number.isEditable());
 assert.equal(await kind.inputValue(),'RETAIL INVOICE');
 assert.equal(await number.inputValue(),'RTL/26-27/00044');
 assert.equal(await page.getByLabel('Sales Ledger').inputValue(),'Local');
 await kind.selectOption('TAX INVOICE');
 assert.equal(await number.inputValue(),'TX/0007');
 await kind.selectOption('RETAIL INVOICE');
 assert.equal(await number.inputValue(),'RTL/26-27/00044');
 const discount=page.getByLabel('Discount for item 1',{exact:true});
 const rate=page.getByLabel('Rate for item 1',{exact:true});
 await discount.fill('33');
 assert.equal(await rate.inputValue(),'321.60');
 assert.ok(!await rate.isEditable());
 await discount.fill('0');
 assert.equal(await rate.inputValue(),'300');
 assert.ok(await rate.isEditable());
 const inputs=page.locator('#line-items input');
 const values=await inputs.evaluateAll(els=>els.map(e=>e.value));
 assert.ok((await page.locator('#line-items').innerText()).includes('Demo goods') && values.includes('300') && values.includes('100'),values.join(','));
 await inputs.nth(values.indexOf('100')).fill('90');
 const save=page.getByText('Save Changes',{exact:true});
 page.once('dialog',d=>d.dismiss());
 await save.click();
 assert.equal(await page.evaluate(()=>window.saved),undefined);
 await kind.selectOption('TAX INVOICE');
 page.once('dialog',d=>d.accept());
 await save.click();
 const saved=await page.evaluate(()=>window.saved);
 assert.equal(saved.transaction_type,'Sales');
 assert.equal(saved.voucher_data.inventory_entries[0].quantity,90);
 assert.equal(saved.voucher_data.grand_total,31860);
 assert.equal(saved.voucher_data.voucher_type_name,'TAX INVOICE');
 assert.equal(saved.voucher_data.voucher_type,'TAX INVOICE');
 assert.equal(saved.voucher_data.voucher_number,'TX/0007');
 assert.equal(saved.voucher_data.invoiceNumber,'TX/0007');
 assert.equal(saved.voucher_data.voucher_number_series,'GST');
 assert.equal(saved.voucher_data.tally_auto_number,true);
 for (const family of ['Sales','Purchase']) {
    const editor=await browser.newPage({viewport:{width:390,height:844}});
    await editor.route('**/*',route=>route.request().isNavigationRequest()
        ? route.fulfill({contentType:'text/html',body:'<main></main>'}) : route.abort());
    await editor.goto('https://invoice.test/form');
    await editor.evaluate(f=>window.family=f,family);
    await editor.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
    await editor.locator('#line-items').waitFor({timeout:12000});
    for(const label of ['Voucher No.','Voucher Number Series','Account Ledger','Party / Ledger','Reference number',
        'Party GSTIN','Place of Supply','Billing Address','Consignee Name','Dispatch Doc No.',
        'E-Way Bill Number','EWB Document Type']) {
        const input=editor.getByLabel(label,{exact:true});
        assert.ok(await input.isVisible(),family+' missing '+label);
        assert.ok(await input.isEditable(),family+' locked '+label);
    }
    await editor.getByText('+ Add additional ledger').click();
    assert.ok(await editor.getByPlaceholder('Search Tally ledgers').isEditable());
    await editor.getByText('Remove ledger').click();
    assert.ok(await editor.getByLabel('Godown',{exact:true}).isVisible());
    assert.equal(await editor.getByLabel('Voucher No.').inputValue(),'INV/1');
    assert.equal(await editor.getByLabel('Voucher Number Series').inputValue(),'Main');
    assert.equal(await editor.getByLabel('Account Ledger').inputValue(),'Saved account');
    const fields=editor.locator('.invoice-field-bar button').first();
    const picker=editor.getByRole('dialog',{name:'Invoice fields'});
    const godown=editor.getByLabel('Godown',{exact:true});
    await godown.fill('Main Location');
    if(process.env.EDITOR_CSS) await editor.addStyleTag({path:process.env.EDITOR_CSS});
    await fields.click();
    if(process.env.VOUCHER_PREVIEW_DIR) await editor.screenshot({path:process.env.VOUCHER_PREVIEW_DIR+'/Fields.png'});
    await picker.getByRole('searchbox').fill('godown');
    await picker.getByRole('switch',{name:'Godown'}).click();
    await picker.getByText('Done').click();
    assert.ok(!await godown.isVisible());
    assert.ok(await editor.getByLabel('Batch / Lot',{exact:true}).isVisible());
    await fields.click();
    await picker.getByText('Required only').click();
    await picker.getByText('Done').click();
    for(const label of ['Party GSTIN','GST rate for item 1','Reference number'])
        assert.ok(!await editor.getByLabel(label,{exact:true}).isVisible(),label);
    for(const label of ['Party / Ledger','Account Ledger'])
        assert.ok(await editor.getByLabel(label,{exact:true}).isVisible(),label);
    await editor.locator('.invoice-field-bar').getByText('Show all').click();
    assert.equal(await godown.inputValue(),'Main Location');
    await fields.click();
    assert.equal(await picker.getByRole('switch',{name:'Godown'}).isChecked(),false);
    await picker.getByText('Show all',{exact:true}).click();
    await picker.getByLabel('Close fields').click();
    await fields.click();
    assert.equal(await picker.getByRole('switch',{name:'Godown'}).isChecked(),false);
    await picker.getByText('Show all',{exact:true}).click();
    await picker.getByRole('switch',{name:'Godown'}).click();
    await picker.getByText('Done').click();
    await editor.evaluate(()=>localStorage.clear());
    await editor.reload();
    await editor.evaluate(f=>window.family=f,family);
    await editor.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
    await editor.locator('#line-items').waitFor({timeout:12000});
    assert.ok(!await godown.isVisible());
    await editor.locator('.invoice-field-bar').getByText('Show all').click();
    assert.ok(await godown.isVisible());
    await editor.getByLabel('Account Ledger').selectOption('Local account');
    for(const input of [editor.getByLabel('GST rate for item 1'),editor.getByPlaceholder('HSN',{exact:true}),editor.getByPlaceholder('pcs',{exact:true})])
        assert.equal(await input.isEditable(),false);
    await editor.getByLabel('Cess for item 1').fill('1');
    assert.equal(await editor.getByPlaceholder('pcs',{exact:true}).inputValue(),'Nos');
    if(family==='Purchase') await editor.getByLabel('GST treatment').selectOption('inter');
    if(process.env.VOUCHER_PREVIEW_DIR && process.env.EDITOR_CSS){
        await editor.addStyleTag({path:process.env.EDITOR_CSS});
        await editor.setViewportSize({width:1024,height:900});
        await editor.evaluate(()=>window.scrollTo(0,0));
        await editor.waitForTimeout(450);
        await editor.screenshot({path:process.env.VOUCHER_PREVIEW_DIR+'/'+family+'.png',fullPage:true});
    }
    await editor.getByText('Save Changes',{exact:true}).click();
    const edit=await editor.evaluate(()=>window.saved?.voucher_data);
    assert.equal(edit?.voucher_family,family);
    assert.equal(edit.voucher_type_name,'Local GST');
    assert.equal(edit.tally_guid,'original');
    assert.equal(edit.inventory_entries[0].gst_rate,18);
    assert.equal(edit.inventory_entries[0].hsn_code,'1234');
    assert.equal(edit.inventory_entries[0].cess_amount,1);
    assert.equal(edit.grand_total,119);
    assert.equal(edit.cgst_amount,family==='Sales'?9:0);
    assert.equal(edit.sgst_amount,family==='Sales'?9:0);
    assert.equal(edit.igst_amount,family==='Purchase'?18:0);
    const field=family.toLowerCase()+'_ledger';
    assert.equal(edit[field],'Local account');
    assert.ok(edit.edit_audit.changes.some(change=>change.field===field));
    await editor.close();
 }
 const purchase=await browser.newPage({viewport:{width:1280,height:900}});
 await purchase.route('**/*',route=>route.abort());
 await purchase.setContent('<main></main>');
 await purchase.evaluate(()=>window.purchase=true);
 await purchase.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
 await purchase.locator('#line-items').waitFor({timeout:12000});
 await purchase.getByLabel('Voucher No.',{exact:true}).fill('PUR/2');
 await purchase.getByLabel('Voucher Number Series').fill('Domestic');
 await purchase.getByLabel('Reference number').fill('SUP-03');
 await purchase.getByLabel('Consignee Name').fill('Store');
 await purchase.getByLabel('Discount for item 1',{exact:true}).fill('10');
 assert.equal(await purchase.getByLabel('Rate for item 1',{exact:true}).inputValue(),'100');
 await purchase.getByLabel('Godown',{exact:true}).fill('Warehouse 1');
 await purchase.getByLabel('Dispatch Doc No.').fill('DC-7');
 await purchase.locator('.invoice-field-bar button').first().click();
 await purchase.getByRole('dialog').getByText('Required only').click();
 await purchase.getByRole('dialog').getByText('Done').click();
 await purchase.getByText('Save Changes',{exact:true}).click();
 const queued=await purchase.evaluate(()=>window.saved);
 assert.equal(queued.transaction_type,'Purchase');
 const data=queued.voucher_data;
 assert.equal(data.voucher_number,'PUR/2');
 assert.equal(data.manual_voucher_number,true);
 assert.equal(data.voucher_number_series,'Domestic');
 assert.equal(data.reference_number,'SUP-03');
 assert.equal(data.consignee_name,'Store');
 assert.equal(data.dispatch_doc_no,'DC-7');
 assert.equal(data.inventory_entries[0].godown_name,'Warehouse 1');
 assert.equal(data.inventory_entries[0].taxable_amount,90);
 assert.equal(data.purchase_ledger,'Supplier purchases');
 console.log('Pending and synced Sales/Purchase edits passed');
} finally {await browser.close()}
