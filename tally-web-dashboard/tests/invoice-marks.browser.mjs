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
import {readInvoiceMark} from './src/lib/invoiceMarkStore.mjs';
import {blankMark} from './src/lib/invoiceMarks.mjs';
import './src/pages/InvoicePreview.css';
const name='DEMO ENTERPRISES';
createRoot(document.querySelector('main')).render(<PdfSettings initial={{style:'classic',hidden:[]}}
  canManage companyName={name} mark={{manager:true,profile:blankMark}} onSave={(prefs,mark)=>{window.saved=mark;}}/>);
window.roundTrip=async()=>{
 const files=new Map();
 let row=null,fail=false;
 const mock={storage:{from:()=>({
   upload:async(path,blob)=>{files.set(path,blob);return {};},
   download:async path=>({data:files.get(path)}),
   remove:async names=>{names.forEach(n=>files.delete(n));return {};}
 })},rpc:async(_,args)=>{
    if(fail) return {error:true};
    if(args.p_save) row=JSON.parse(JSON.stringify(args.p_save));
    return {data:{company:args.p_company,manager:true,profile:row}};
 }};
 const save=(draft,prev)=>readInvoiceMark(mock,'company',draft,prev);
 const opts=window.saved.seal_options;
 const size=window.saved.signature_size, strength=window.saved.signature_ink;
 const first=await save(window.saved);
 await save({...first.profile,signature_size:75},first.profile);
 if((await save()).profile.signature_size!==75 || files.size!==1) throw Error('Resize did not persist');
 if(files.size!==1 || row.png || row.strokes.length) throw Error('Expected just one PNG');
 fail=true;
 await save(window.saved,first.profile).then(()=>{throw Error('Should fail')},()=>{});
 fail=false;
 if(files.size!==1) throw Error('Failed save cleanup');
 await save(window.saved,first.profile);
 if(files.size!==1) throw Error('Replacement cleanup');
 window.saved=(await save()).profile;
 if(window.saved.signature_ink!==strength || window.saved.signature_size!==size) throw Error('Size lost on reload');
 if(window.saved.seal_options.shape!==opts.shape || window.saved.seal_options.style!==opts.style) throw Error('Seal lost');
 const {image,blob}=window.saved.png;
 const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
 const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
 const pixels=ctx.getImageData(0,0,c.width,c.height).data;
 const alpha=pixels.filter((v,i)=>i%4===3);
 if(!alpha.includes(0)||!alpha.some(a=>a>160)) throw Error('Missing ink or transparency');
 await save(blankMark,window.saved);
 if(files.size) throw Error('Removal cleanup');
 return [blob.size,image.width,blob.type];
};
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
 for(const style of ['Royal Ring','Monogram','Banner','Classic']){
   for(const shape of ['Square','Rectangle','Round']){
     for(const option of [style,shape]){
       const button=page.locator('.seal-choices').getByText(option,{exact:true});
       await button.click();
       assert.equal(await button.getAttribute('aria-pressed'),'true');
     }
     assert.ok(await page.locator('.mark-proof canvas').evaluate(c=>c.getContext('2d').getImageData(450,0,300,300).data.some(v=>v)));
   }
 }
 await page.getByText('Red',{exact:true}).click();
 await page.getByText('Use signature',{exact:true}).click();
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
 await page.getByRole('button',{name:'Save for company'}).click();
 const saved=await page.evaluate(()=>window.saved);
 assert.ok(saved.signed && saved.seal && saved.ink==='red' && saved.strokes.length===1);
 const pdfs=await page.evaluate(()=>window.renderAll());
 assert.equal(Object.keys(pdfs).length,7);
 for(const [id,data] of Object.entries(pdfs)){
   if(process.env.SAMPLE_DIR) writeFileSync(process.env.SAMPLE_DIR+'/mark-'+id+'.pdf',Buffer.from(data,'base64'));
 }
 const slider=page.getByRole('slider',{name:'Signature size'});
 const inkWidth=async()=>page.locator('.mark-proof canvas').evaluate(async c=>{
    await new Promise(requestAnimationFrame);
    const ctx=c.getContext('2d'), data=ctx.getImageData(0,0,c.width,c.height).data;
    let left=c.width,right=0;
    for(let i=3;i<data.length;i+=4) if(data[i]>80){
       const x=((i-3)/4)%c.width;
       if(x>320){left=Math.min(left,x);right=Math.max(right,x);}
    }
    return right-left;
 });
 const ink=page.getByRole('slider',{name:'Ink intensity'});
 const density=()=>page.locator('.mark-proof canvas').evaluate(async c=>{
    await new Promise(requestAnimationFrame);
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    const sums=[0,0];
    for(let i=0;i<d.length;i+=4) sums[(i/4)%c.width<320?0:1]+=d[i+3]*(765-d[i]-d[i+1]-d[i+2]);
    return sums;
 });
 const checkSizes=async()=>{
    await slider.press('Home');
    assert.equal(await slider.inputValue(),'50');
    const small=await inkWidth();
    await page.locator('.mark-size:not(.mark-ink) button').click();
    assert.equal(await slider.inputValue(),'100');
    const normal=await inkWidth();
    await slider.press('End');
    assert.equal(await slider.inputValue(),'150');
    const large=await inkWidth();
    await ink.press('Home');
    const light=await density();
    await page.locator('.mark-ink button').click();
    const normalInk=await density();
    await ink.press('End');
    const dark=await density();
    assert.ok(light[1]<normalInk[1] && normalInk[1]<dark[1]);
    assert.equal(light[0],dark[0]);
    assert.ok(small>0 && normal>small*1.8 && large>normal*1.4,[small,normal,large].join(','));
 };
 await checkSizes();
 await page.locator('.mark-size:not(.mark-ink) button').click();
 await page.locator('.mark-ink button').click();
 const upload=page.locator('input[aria-label="Signature photo"]');
 const fixture=async (kind,blank=false,width=1000)=>Buffer.from(await page.evaluate(({kind,blank,width})=>{
   const c=document.createElement('canvas'); c.width=width;c.height=width/3;
   const ctx=c.getContext('2d');ctx.scale(width/1000,width/1000);
   if(kind!=='png'){ctx.fillStyle='white';ctx.fillRect(0,0,1000,334);}
   if(!blank){
     ctx.lineWidth=11;ctx.strokeStyle='#153879';ctx.beginPath();ctx.moveTo(40,240);
     ctx.bezierCurveTo(400,-220,170,420,480,135);
     ctx.bezierCurveTo(200,355,590,60,640,190);
     ctx.lineTo(940,80);ctx.stroke();
   }
   return c.toDataURL('image/'+kind).split(',')[1];
 },{kind,blank,width}),'base64');
 await upload.setInputFiles({name:'bad.jpg',mimeType:'image/jpeg',buffer:Buffer.from('bad')});
 await page.getByText('Choose a JPG', {exact:false}).waitFor();
 await upload.setInputFiles({name:'empty.png',mimeType:'image/png',buffer:await fixture('png',true)});
 await page.getByText('Use a clear', {exact:false}).waitFor();
 await page.getByRole('button',{name:'Save for company'}).click();
 assert.deepEqual(await page.evaluate(()=>window.saved),saved);
 for(const kind of ['png','jpeg','webp']){
   await upload.setInputFiles({name:'signature.'+kind,mimeType:'image/'+kind,buffer:await fixture(kind,false,kind==='png'?300:1000)});
   await page.getByText('Check the preview',{exact:false}).waitFor();
   await checkSizes();
   await page.getByRole('button',{name:'Save for company'}).click();
   const [size,width,type]=await page.evaluate(()=>window.roundTrip());
   assert.ok(size>0 && size<=24576 && width>220 && type==='image/png');
   console.log(kind,size,'bytes');
 }
 if(process.env.SIGNATURE_SAMPLE){
    await upload.setInputFiles(process.env.SIGNATURE_SAMPLE);
    await page.getByText('Check the preview',{exact:false}).waitFor();
    await page.getByRole('button',{name:'Save for company'}).click();
    console.log('Phone photo',await page.evaluate(()=>window.roundTrip()));
    assert.ok(await inkWidth()>500);
 }
 const largePdfs=await page.evaluate(()=>window.renderAll());
 assert.equal(Object.keys(largePdfs).length,7);
 if(process.env.SAMPLE_DIR) for(const [id,data] of Object.entries(largePdfs))
    writeFileSync(process.env.SAMPLE_DIR+'/large-'+id+'.pdf',Buffer.from(data,'base64'));
 await page.getByRole('button',{name:'Draw instead'}).click();
 await stroke();
 await page.getByRole('button',{name:'Save for company'}).click();
 assert.ok(await page.evaluate(()=>!window.saved.png && window.saved.strokes.length===1));
 console.log('PASS mobile seal, drawing, undo, clear, six PDF themes and queue');
} finally {await browser.close()}
