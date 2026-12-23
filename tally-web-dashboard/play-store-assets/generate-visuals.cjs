const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname,'..');
process.chdir(root);
const out = process.argv[2] || 'dist/store-preview';
fs.mkdirSync(out,{recursive:true});
const layout = fs.readFileSync('src/components/layout/AppLayout.tsx','utf8');
const slice = (a,b)=>layout.slice(layout.indexOf(a),layout.indexOf(b,layout.indexOf(a)));
const header = slice('<header className={`standard-mobile-header','</header>')+'</header>';
const nav = (slice('<nav className="app-bottom-nav','</nav>')+'</nav>').replace(/const prefetchOnHover[^]*?return \(\s*<SafeLink/,'const prefetchOnHover=()=>{}; return (<SafeLink');
const links = slice('const bottomNavItems','[homePath]);')+'[homePath]);';
const entry = `
import React,{useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter,Link as SafeLink,useLocation} from 'react-router-dom';
import {Menu,Plus,LayoutDashboard,FileText,Users,TrendingUp,BarChart3} from 'lucide-react';
import Vouchers from './src/pages/VouchersPage';
import Reports from './src/pages/ReportsPage';
import DayBook from './src/pages/DayBookPage';
import Parties from './src/pages/LedgersPage';
import {useAuth} from './src/contexts/AuthContext';
function App(){
 const location=useLocation(),homePath='/dashboard',pendingOffline=0,{selectedCompany}=useAuth();
 ${links}
 const Page={'/vouchers':Vouchers,'/ledgers':Parties,'/reports':Reports,'/day-book':DayBook}[location.pathname];
 return <div className="app-shell ledger-layout flex min-h-screen relative overflow-x-hidden bg-[var(--background)]"><main className="flex-1 min-w-0">
 ${header}
 <div className="app-content app-content-standard px-[2px] py-1 pb-24 md:pb-6"><Page/></div></main>${nav}</div>
}
createRoot(document.getElementById('app')).render(<MemoryRouter initialEntries={[window.location.hash.slice(1)]}><QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider></MemoryRouter>);
`;
// The capture bundle uses offline example rows. Never open a real account to make store art.
const fixtures = `
const names=['Orchid Paper Co.','Maple Stationery','Cedar Books','Indigo Prints','Sunrise Supplies','Birch Traders','Amber Office','Lakeview Stores','Evergreen Paper','Lotus Packaging'];
const today = new Date().toLocaleDateString('sv-SE');
const amounts=[18250,12000,9400,8350,7200,6500,5350,4210,3300,1750];
const vouchers=names.map((party_name,i)=>({id:'v'+i,party_name,voucher_number:'10'+i,voucher_type:['Sales','Receipt','Purchase','Payment'][i%4],total_amount:amounts[i],grand_total:amounts[i],voucher_date:today,created_at:today+'T1'+(9-i)+':00:00Z'}));
const ledgers=names.map((name,i)=>({id:'l'+i,master_id:i+1,name,parent:i%3?'Sundry Creditors':'Sundry Debtors',parent_group:i%3?'Sundry Creditors':'Sundry Debtors',current_balance:amounts[i]*(i%3?-1:1),closing_balance:amounts[i]*(i%3?-1:1)}));
const rows={vouchers,ledgers,pending_transactions:location.hash==='#/vouchers'?[{id:'q1',status:'pending',transaction_type:'Sales',created_at:today,voucher_data:{party_name:'Pine Books',grand_total:2400,voucher_date:today}}]:[]};
export const supabase={from:t=>{const data=rows[t]||[];const q=new Proxy({},{get:(_,k)=>k==='then'?cb=>cb({data,count:data.length,error:null}):()=>q});return q}};
const auth={selectedCompany:{id:'demo',name:'Sample Books'},user:{id:'preview'},can:()=>true};
export const useAuth=()=>auth;
const y=new Date().getFullYear()-(new Date().getMonth()<3?1:0);
export const getFYDates=()=>({from:y+'-04-01',to:(y+1)+'-03-31'});
export const useFY=()=>({selectedFY:'FY '+y+'-'+String(y+1).slice(-2),fyDates:getFYDates()});
export const pendingTransactionApi={},voucherApi={},ledgerApi={};
`;
esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},outfile:path.join(out,'app.js'),bundle:true,jsx:'automatic',minify:true,define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/\/(contexts\/(AuthContext|FYContext)|lib\/(supabase|insforge))$/},()=>({path:'fixtures',namespace:'demo'}));
 b.onLoad({filter:/.*/,namespace:'demo'},()=>({contents:fixtures}));
}}]}).then(()=>{
 const dir='dist/assets',css=fs.readdirSync(dir).find(n=>/^index-.*css$/.test(n));
 fs.copyFileSync(path.join(dir,css),path.join(out,'index.css'));
 const html='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="index.css"><link rel="stylesheet" href="app.css"><style>::-webkit-scrollbar{display:none} *{animation-duration:0s!important;animation-delay:0s!important;transition:none!important} [style*="opacity: 0"]{opacity:1!important;transform:none!important}</style><div id="app"></div><script>window.onerror=m=>document.body.innerText=m</script><script src="app.js"></script>';
 fs.writeFileSync(path.join(out,'screen.html'),html);
 for(const route of ['vouchers','ledgers','reports','day-book']) fs.writeFileSync(path.join(out,route+'.html'),'<!doctype html><body style="margin:0;overflow:hidden"><iframe style="border:0;transform-origin:top left;transform:scale(3)" width="360" height="640" src="screen.html#/'+route+'"></iframe>');
 const icon=fs.readFileSync('public/app_icon.svg','utf8').replace('clip-path="url(#syncoraSquircle)"','').replace(/<rect x="25".*\/>/,'').replaceAll('="1024"','="512"');
 fs.writeFileSync(path.join(out,'icon.html'),'<!doctype html><body style="margin:0;overflow:hidden">'+icon);
});
