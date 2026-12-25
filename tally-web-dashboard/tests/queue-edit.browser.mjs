// Run from tally-web-dashboard with Chromium and playwright-core. No live data.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const fixture=`
const selectedCompany={id:'A',name:'Demo',state:'Uttar Pradesh'};
export const useAuth=()=>({selectedCompany,user:{id:'mock'},can:()=>true});
export const pendingTransactionApi={};
const row={id:'1',company_id:'A',status:'pending',transaction_type:'RETAIL INVOICE',voucher_data:{
    syncora_series:'1',party_name:'Cash',voucher_date:'2026-12-25',voucher_type_name:'RETAIL INVOICE',
    sales_ledger:'Local',inventory_entries:[],items:[{stock_item_name:'Demo goods',quantity:100,unit:'BAG',rate:300,gst_rate:18,taxable_amount:30000}],
    taxable_amount:30000,grand_total:30000,cgst_amount:2700,sgst_amount:2700}};
export const supabase={from(table){return {
    select(){return this},eq(){return this},order(){return this},range(){return {data:[]}},limit(){return {data:[]}},
    update(data){window.saved=data;return this},single(){return {data:table==='pending_transactions'?row:null}}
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
 page.setDefaultTimeout(4000);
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
 const inputs=page.locator('#line-items input');
 const values=await inputs.evaluateAll(els=>els.map(e=>e.value));
 assert.ok((await page.locator('#line-items').innerText()).includes('Demo goods') && values.includes('300') && values.includes('100'),values.join(','));
 await inputs.nth(values.indexOf('100')).fill('90');
 const save=page.getByText('Save Changes',{exact:true});
 page.once('dialog',d=>d.dismiss());
 await save.click();
 assert.equal(await page.evaluate(()=>window.saved),undefined);
 page.once('dialog',d=>d.accept());
 await save.click();
 const saved=await page.evaluate(()=>window.saved);
 assert.equal(saved.transaction_type,'Sales');
 assert.equal(saved.voucher_data.inventory_entries[0].quantity,90);
 assert.equal(saved.voucher_data.grand_total,31860);
 assert.equal(saved.voucher_data.voucher_type_name,'RETAIL INVOICE');
 console.log('Queue edit passed');
} finally {await browser.close()}
