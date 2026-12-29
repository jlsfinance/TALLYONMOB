import {build} from 'esbuild';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const mock=`
import {useState} from 'react';
export const useAuth=()=>{
 const [companies,set]=useState([{id:'one',owner_id:'owner',name:'First demo'},{id:'two',owner_id:'other',name:'Second demo'}]);
 return {user:{id:window.role},isPlatformAdmin:window.role==='admin',companies,refreshCompanies:async()=>({}),
 deleteCompany:async id=>{window.calls.push(id);set(list=>list.filter(c=>c.id!==id));return {success:true}}}
};
export const supabase={channel(){return this},on(){return this},subscribe(){return this},removeChannel(){},
 from(){return this},select(){return this},eq(){return this},in(){return this},not(){return this},order(){return this},limit(){return {data:[]}}};
export const useSafeNavigate=()=>({}),useTheme=()=>({}),PageSearch=()=>null,APP_INFO={};
export default ()=>null;`;
const bundle=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import Page from './src/pages/SelectCompanyPage';
 createRoot(document.querySelector('main')).render(<MemoryRouter><Page/></MemoryRouter>);
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/\/(AuthContext|insforge|useSafeNavigate|ThemeContext|ContactProfile|PageSearch|appInfo)$/},()=>({path:'mock',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:mock,resolveDir:process.cwd()}));
}}],jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
try {
 for (const role of ['member','owner','admin']){
   const page=await browser.newPage({viewport:{width:390,height:840}});
   page.setDefaultTimeout(7000);
   await page.route('**/*',r=>r.abort());
   await page.setContent('<main></main>');
   await page.evaluate(role=>{window.role=role;window.calls=[]},role);
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const actions=page.getByLabel('Actions for First demo');
   await actions.click();
   if(role==='member')assert.ok(await page.getByRole('menuitem',{name:'Owner only'}).isDisabled());
   else {
     const remove=page.getByRole('menuitem',{name:'Delete'});
     await remove.click();
     await page.getByRole('button',{name:'Cancel'}).click();
     assert.deepEqual(await page.evaluate(()=>window.calls),[]);
     await actions.click();
     await remove.click();
     await page.getByRole('button',{name:'Delete company'}).click();
     await actions.waitFor({state:'hidden'});
     assert.deepEqual(await page.evaluate(()=>window.calls),['one']);
     assert.ok(await page.getByLabel('Actions for Second demo').isVisible());
   }
   await page.close();
 }
 console.log('PASS owner, admin, member, cancellation and selected company only');
} finally {await browser.close()}
