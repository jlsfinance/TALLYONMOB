import test from 'node:test';
import assert from 'node:assert/strict';
import {QueryClient} from '@tanstack/react-query';
import {salesQueries} from '../src/lib/salesReads.mjs';
import {salesFigures} from '../src/lib/bookLists.mjs';

const scope = ['user','company','FY 2026-27','2026-04-01','2027-03-31'];
const rows = Array.from({length:2350},(_,i)=>({
    id:String(i).padStart(4,'0'), voucher_type:['Sales','Sales Invoice','Sales Voucher'][i%3],
    voucher_date:'2026-12-01',grand_total:1.23,is_cancelled:i===7,is_optional:i===13
}));

test('cold Sales renders the first active bills before remaining requests finish, without refetch on navigation',async()=>{
    const client = new QueryClient();
    const ranges = [];
    let release;
    const gate = new Promise(resolve=>{release=resolve});
    const db = {from(table){
        return {select(){return this}, eq(){return this}, in(){return this}, or(){return this},
            gte(){return this}, lte(){return this}, order(){return this},
            async range(a,b){
                if(table==='voucher_types') return {data:[]};
                if(table==='pending_transactions') return {data:[{id:'pending',status:'processing',voucher_data:{total:99}}]};
                ranges.push([a,b]);
                if(a) await gate;
                return {data:rows.slice(a,b+1),count:rows.length};
            }};
    }};
    try {
        const q=salesQueries(client,db,...scope);
        const warm=client.prefetchQuery(q.posted);
        const opened=client.fetchQuery(salesQueries(client,db,...scope).posted);
        const pending=await client.fetchQuery(q.pending);
        assert.equal(client.getQueryData(q.previewKey).length,58);
        assert.equal(client.getQueryData(q.posted.queryKey),undefined);
        release();
        const all=await opened;
        await warm;
        assert.deepEqual(ranges,[[0,59],[60,1059],[1060,2059],[2060,3059]]);
        assert.deepEqual(salesFigures([...all,...pending]),{count:2348,total:2888.04});
        assert.equal(new Set(all.map(row=>row.id)).size,2348);
    } finally {release();client.clear()}
});

test('fresh dashboard sales skip posted requests and respect user, FY, company and invalidation',async()=>{
    const client=new QueryClient();
    const key=['dashboard-fy-v4','company','FY 2026-27','user'];
    try {
        client.setQueryData(key,{recentVouchers:[...rows.slice(0,20).reverse(),{...rows[0],voucher_type:'Receipt'}]});
        const q=salesQueries(client,null,...scope);
        await client.prefetchQuery(q.posted);
        const sales=client.getQueryData(q.posted.queryKey);
        assert.equal(sales.length,18);
        assert.equal(sales[0].id,'0000');
        for(const index of [0,1,2]){
            const changed=[...scope];changed[index]='other';
            assert.equal(salesQueries(client,null,...changed).posted.initialData(),undefined);
        }
        await client.invalidateQueries({queryKey:key});
        assert.equal(salesQueries(client,null,...scope).posted.initialData(),undefined);
    } finally {client.clear()}
});
