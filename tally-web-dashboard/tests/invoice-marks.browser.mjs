// Offline fixture: draw on mobile, then render every invoice theme and the queue.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const result=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client';
import {PdfSettings} from './src/pages/PdfSettings.jsx';
import {buildVoucherPdf,pdfColumns} from './src/lib/buildVoucherPdf.mjs';
import {buildQueuedPdf} from './src/lib/queuedVoucherPdf.mjs';
import {renderStyledInvoicePDF} from './src/pages/InvoiceStyledDocument.jsx';
import {INVOICE_STYLES} from './src/lib/invoiceThemes.mjs';
import {blankMark} from './src/lib/invoiceMarks.mjs';
import './src/pages/InvoicePreview.css';
const name='DEMO ENTERPRISES';
createRoot(document.querySelector('main')).render(<PdfSettings initial={{style:'classic',hidden:[]}}
  canManage companyName={name} mark={{manager:true,profile:blankMark}} onSave={(prefs,mark)=>{window.saved=mark;}}/>);
window.renderAll=async()=>{
 const invoice={voucher_type:'Sales',invoice_number:'DEMO-42',voucher_number:'DEMO-42',voucher_date:'2026-12-25',invoice_date:'2026-12-25',
 party_name:'Demo Buyer',party_ledger_name:'Demo Buyer',taxable_amount:900,net_amount:1062,grand_total:1062,cgst_amount:81,sgst_amount:81};
 const companyInfo={name,invoiceMark:window.saved,state:'Rajasthan',address:'Market Road'};
 const items=[{stock_item_name:'Sample product',quantity:10,unit:'BOX',rate:100,discount_percent:10,amount:900,taxable_value:900,gst_rate:18,hsn_code:'69072100'}];
 const output={};
 for(const activeTemplate of INVOICE_STYLES) {
   const opts={invoice,items,companyInfo,ledgerLineEntries:[],hidden:[],columnVisibility:pdfColumns(items,invoice,companyInfo,[]),
       hsnSummary:[],activeTemplate,template:activeTemplate.id,renderStyledInvoicePDF,formatDate:d=>d};
   const doc=await buildVoucherPdf(opts);
   const unsigned=await buildVoucherPdf({...opts,hidden:['sign']});
   const count=d=>(d.output().match(/\\/Subtype \\/Image/g)||[]).length;
   if(count(doc)<=count(unsigned)) throw Error('Missing ink '+activeTemplate.id);
   output[activeTemplate.id]=doc.output('datauristring').split(',')[1];
 }
 const {doc}=await buildQueuedPdf({...invoice,items,syncora_series:'1'},companyInfo,'Pending queue · Awaiting Tally sync',{invoice:{style:'classic',hidden:[]}});
 output.queue=doc.output('datauristring').split(',')[1];
 return output;
};
`,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',outdir:'out',write:false,
define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'},plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/CompanyPaymentSettings$/},()=>({path:'test',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const CompanyPaymentSettings=()=>null;'}));
}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
try{
 const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:true});
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>console.error(e));
 await page.route('**/*',r=>r.abort());
 await page.setContent('<main></main>');
 await page.addStyleTag({content:result.outputFiles.find(f=>f.path.endsWith('.css')).text});
 await page.addScriptTag({content:result.outputFiles.find(f=>f.path.endsWith('.js')).text});
 await page.getByText('Payment & footer',{exact:false}).first().click();
 await page.getByText('Automatic company seal').click();
 await page.getByText('Red',{exact:true}).click();
 await page.getByText('Draw signature',{exact:true}).click();
 const pad=page.locator('.mark-pad');
 await pad.scrollIntoViewIfNeeded();
 const cdp=await page.context().newCDPSession(page);
 const stroke=async()=>{
    await pad.scrollIntoViewIfNeeded();
    const box=await pad.boundingBox();
    for(const [i,[x,y]] of [[.08,.74],[.26,.18],[.21,.72],[.5,.16],[.38,.73],[.56,.42],[.58,.65],[.69,.42],[.72,.51],[.93,.3]].entries())
        await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:box.x+box.width*x,y:box.y+box.height*y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 await stroke();
 await page.getByText('Undo',{exact:true}).click();
 await stroke();
 await page.getByText('Clear',{exact:true}).click();
 await stroke();
 await page.getByText('Save for company').click();
 const saved=await page.evaluate(()=>window.saved);
 assert.ok(saved.signed && saved.seal && saved.ink==='red' && saved.strokes.length===1);
 const pdfs=await page.evaluate(()=>window.renderAll());
 assert.equal(Object.keys(pdfs).length,7);
 for(const [id,data] of Object.entries(pdfs)){
   if(process.env.SAMPLE_DIR) writeFileSync(process.env.SAMPLE_DIR+'/mark-'+id+'.pdf',Buffer.from(data,'base64'));
 }
 console.log('PASS mobile seal, drawing, undo, clear, six PDF themes and queue');
} finally {await browser.close()}
