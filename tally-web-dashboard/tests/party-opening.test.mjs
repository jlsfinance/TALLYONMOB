import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {QueryClient} from '@tanstack/react-query';
import {readDashboardPages,recentByParty} from '../src/lib/dashboardReads.mjs';

test('party pointer, tap and detail reuse one in-flight master and history',async()=>{
    const source = await readFile(new URL('../src/lib/ledgerQueries.ts',import.meta.url),'utf8');
    const {code} = await transform(source,{loader:'ts',format:'esm'});
    const moduleCode = code.replace('./ledgerPeriod.mjs',new URL('../src/lib/ledgerPeriod.mjs',import.meta.url).href);
    const {warmLedger,masterQuery,historyQuery} = await import('data:text/javascript;base64,'+Buffer.from(moduleCode).toString('base64'));
    const client = new QueryClient();
    const party = {id:'10000000-3333-2222-1111-123456789012',name:'Party'};
    const calls=[];
    const db={from(table){
        calls.push(table);
        return {select(){return this},eq(){return this},ilike(){return this},order(){return this},
            async maybeSingle(){return {data:party}},
            async range(){return {data:[]}}};
    }};
    try {
        warmLedger(client,db,'user','company',party);
        warmLedger(client,db,'user','company',party);
        assert.equal((await client.fetchQuery(masterQuery(db,'user','company',party.id))).name,party.name);
        await client.fetchQuery(historyQuery(db,'user','company',party.name));
        assert.deepEqual(calls.sort(),['ledgers','voucher_ledger_entries','vouchers']);
        assert.equal(client.getQueryData(historyQuery(db,'user','other',party.name).queryKey),undefined);
    } finally {client.clear()}
});

test('4919 FY vouchers keep ordering across concurrent pages and one failed page rejects',async()=>{
    const rows=Array.from({length:4919},(_,id)=>({id,party_name:id%2?'A':'B'}));
    let inflight=0, peak=0;
    const build=count=>({async range(a,b){
        peak=Math.max(peak,++inflight);
        await Promise.resolve();
        inflight--;
        return {data:rows.slice(a,b+1),count:count?rows.length:null};
    }});
    const result=await readDashboardPages(build);
    assert.deepEqual(result,rows);
    assert.equal(peak,4);
    assert.deepEqual(recentByParty(result).A.map(v=>v.id),[1,3,5,7,9,11]);
    await assert.rejects(readDashboardPages(first=>first?build(true):{range:()=>({error:Error('page failed')})}),/page failed/);
});
