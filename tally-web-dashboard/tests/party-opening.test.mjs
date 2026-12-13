import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {QueryClient} from '@tanstack/react-query';
import {readDashboardPages,recentByParty} from '../src/lib/dashboardReads.mjs';

import {adjacentLedgerYear, readVisibleLedgers, reconcileLedgerPeriod} from '../src/lib/ledgerPeriod.mjs';

async function ledgerQueries() {
    const source = await readFile(new URL('../src/lib/ledgerQueries.ts',import.meta.url),'utf8');
    const {code} = await transform(source,{loader:'ts',format:'esm'});
    const moduleCode = code.replace('./ledgerPeriod.mjs',new URL('../src/lib/ledgerPeriod.mjs',import.meta.url).href);
    return import('data:text/javascript;base64,'+Buffer.from(moduleCode).toString('base64'));
}

test('party pointer, tap and detail reuse one in-flight master and history',async()=>{
    const {warmLedger,masterQuery,historyQuery} = await ledgerQueries();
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

const sampleParty = {id:'10000000-3333-2222-1111-123456789012',name:'Party & Co'};
function visibleDB({truncated=false, linked=false}={}) {
    const calls = [];
    return {calls,from(table){
        calls.push(table);
        return {
            select(){return this},eq(){return this},or(){return this},
            in(){return {data:[sampleParty]}},
            limit(){
                if (table==='voucher_ledger_entries') return {count:truncated ? 800 : 1, data:[
                    {ledger_name:'PARTY & CO',voucher_id:linked?'other':'one',amount:10,is_debit:true}
                ]};
                return {count:2,data:[
                    {id:'one',party_name:'Party & Co',voucher_date:'2025-10-01'},
                    {id:'two',party_name:'Somebody Else',voucher_date:'2025-10-01'}
                ]};
            }
        };
    }};
}

test('prepared ledger opens with zero additional master or history requests',async()=>{
    const {prepareVisibleLedgers,warmLedger,masterQuery,historyQuery} = await ledgerQueries();
    const db=visibleDB(), client=new QueryClient();
    try {
        await prepareVisibleLedgers(client,db,'u','c',[sampleParty]);
        assert.equal(db.calls.length,3);
        warmLedger(client,db,'u','c',sampleParty);
        await client.fetchQuery(masterQuery(db,'u','c',sampleParty.id));
        const history=await client.fetchQuery(historyQuery(db,'u','c',sampleParty.name));
        assert.deepEqual(history.vouchers.map(v=>v.id),['one']);
        assert.equal(history.entries.length,1);
        assert.equal(db.calls.length,3);
    } finally {client.clear()}
});

test('incomplete batches, indirect vouchers and wildcard names use individual lookups',async()=>{
    for (const options of [{truncated:true},{linked:true}]) {
        const [result]=await readVisibleLedgers(visibleDB(options),'c',[sampleParty]);
        assert.equal(result.history,undefined);
    }
    const db=visibleDB();
    await readVisibleLedgers(db,'c',[{...sampleParty,name:'Test_10%'}]);
    assert.equal(db.calls.length,0);
});

test('items year arrows update the ledger range across the March cutoff',()=>{
    const previous=adjacentLedgerYear('2026-04-01',-1);
    assert.deepEqual(previous,{from:'2025-04-01',to:'2026-03-31'});
    const next=adjacentLedgerYear('2026-03-31',1);
    assert.deepEqual(next,{from:'2026-04-01',to:'2027-03-31'});
    const vouchers=[{id:'a',voucher_date:'2026-03-31'},{id:'b',voucher_date:'2026-04-01'}];
    const entries=vouchers.map(v=>({voucher_id:v.id,amount:12,is_debit:true}));
    const ids=range=>reconcileLedgerPeriod(vouchers,entries,0,range.from,range.to).transactions.map(v=>v.id);
    assert.deepEqual(ids(previous),['a']);
    assert.deepEqual(ids(next),['b']);
});
