import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const bundle = await build({
    entryPoints: ['src/pages/LiveKeepingsDashboard.tsx'], bundle:true, write:false,
    platform:'node', format:'cjs', jsx:'automatic', loader:{'.css':'empty'},
    external:['react','react/jsx-runtime','lucide-react','date-fns'],
    plugins:[{name:'dashboard-fixture',setup(builder) {
        builder.onResolve({filter:/^(?:@\/|\.\.\/|@tanstack\/react-query|react-hot-toast|react-router-dom)/},
            args=>({path:args.path,namespace:'fixture'}));
        builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
            export const APP_INFO={siteUrl:'https://tallyonmob.com',pcDownloadUrl:'https://tallyonmob.com/api/connector-download'};
            export const useAuth=()=>({selectedCompany:{id:'company',name:'Test'},user:{id:'user'}});
            export const useTheme=()=>({isDark:globalThis.dark});
            export const useCompanyPayments=()=>({});
            export const useNavigate=()=>()=>{};
            export const useFY=()=>({selectedFY:'FY 2026-27',fyDates:{},stepFY(){}});
            export const formatFYRange=fy=>fy;
            export const useQuery=({queryKey})=>queryKey[0]==='dashboard-fy-v4'?globalThis.state:{};
            export const HeaderPortal=({children})=>children, PageSearch=()=>null;
            export const warmLedger=()=>{}, shareVoucherOnWhatsApp=()=>{};
            export const supabase={},pendingTransactionApi={},queryClient={};
            export const loadFamilies=()=>{},familyOf=v=>v.voucher_type,postedVoucher=()=>true;
            export const activeSale=()=>{},salesFigures=()=>{},dashboardStock=()=>{},directoryQuery=()=>{},readDashboardPages=()=>{};
            export default {};
        `}));
    }}],
});
const sandbox={window:{matchMedia:()=>({matches:false})},module:{exports:{}},require:createRequire(import.meta.url)};
vm.runInNewContext(bundle.outputFiles[0].text,sandbox);
function render(state,dark=false) {
    sandbox.state=state;
    sandbox.dark=dark;
    return renderToStaticMarkup(React.createElement(sandbox.module.exports.default));
}

for (const dark of [false,true]) {
    test('dashboard retains mobile and desktop controls and hides unknown figures in '+(dark?'dark':'light')+' mode',()=>{
        const html=render({isLoading:true},dark);
        assert.doesNotMatch(html,/g-home-skeleton|g-home-skel-block|₹0|No transactions|No overdue debtors|Stock levels are healthy/);
        assert.ok(html.includes('/create-invoice') || html.includes('New invoice'));
        const [mobile,desktop]=html.split('dashboard-desktop-controls');
        assert.ok(mobile.includes('Quick actions') && mobile.includes('Recent activity'));
        assert.match(mobile,/Total sales[\s\S]*?g-home-tile-value--hero"><span aria-hidden="true" class="dashboard-value-placeholder"/);
        assert.equal((desktop.match(/data-metric=/g)||[]).length,6);
        assert.ok(desktop.includes('dashboard-value-placeholder') && desktop.includes('Total Inflow'));
        assert.ok(mobile.includes('is-count') && desktop.includes('is-count'));
    });
}

test('cached figures survive refresh, and genuine zeros and empty lists appear after load',()=>{
    const html=render({data:{totalSales:725,salesCount:3,recentVouchers:[]},isFetching:true});
    assert.doesNotMatch(html,/dashboard-value-placeholder|Loading dashboard figures/);
    assert.match(html,/₹725/);
    assert.match(html,/3 bills/);
    assert.match(html,/₹0/);
    assert.match(html,/No transactions found/);
});

test('failed first read offers retry instead of infinite shimmer',()=>{
    const html=render({isError:true});
    assert.match(html,/Retry/);
    assert.doesNotMatch(html,/dashboard-value-placeholder/);
});

test('the sidebar offers the Windows connector from the app download endpoint',()=>{
    const layout=readFileSync('src/components/layout/AppLayout.tsx','utf8');
    const config=readFileSync('src/config/appInfo.ts','utf8');
    assert.match(layout,/<a href=\{APP_INFO.pcDownloadUrl\}[^>]*aria-label="Download PC App"/);
    assert.match(layout,/<SidebarAccountActions[\s/>]/);
    assert.ok(config.includes('https://pilot-connector.tallyonmob.com/updates/oracle-test/setup.exe'));
    assert.ok(config.includes(": siteUrl + '/api/connector-download'"));
});
