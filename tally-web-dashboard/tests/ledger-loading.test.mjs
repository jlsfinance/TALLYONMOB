import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLedgerHistory, loadLedgerItems } from '../src/lib/ledgerPeriod.mjs';

test('initial history omits inventory and raw data, retaining every linked voucher', async () => {
    const entries = Array.from({length: 1005}, (_, voucher_id) => ({voucher_id: voucher_id + 1}));
    const db = { from(table) {
        if (table==='voucher_types') return {select(){return this},eq(){return this},order(){return this},range(){return {data:[]}}};
        assert.ok(['voucher_ledger_entries', 'vouchers'].includes(table));
        return {
            select(fields) { assert.doesNotMatch(fields, /raw_data|[*]/); return this; },
            eq() { return this; }, order() { return this; }, ilike() { return this; },
            range(a,b) { return {data: table === 'vouchers' ? [] : entries.slice(a,b+1)}; },
            in(key,ids) {
                assert.ok(ids.length <= 75);
                return {data:ids.map(id=>({id:String(id), voucher_date:'2026-01-01'}))};
            },
        };
    }};
    const result = await loadLedgerHistory(db, 'company', 'Bank');
    assert.equal(result.vouchers.length, entries.length);
    assert.equal(result.entries.length, entries.length);
});

test('items paginate stock lines and only fetch raw fallback for uncovered inventory vouchers', async () => {
    const lines = Array.from({length:1001}, () => ({voucher_id:'a'}));
    const db = { from(table) {
        return {
            select() { return this; }, eq() { return this; }, order() { return this; },
            in(key, ids) {
                if (table === 'vouchers') {
                    assert.deepEqual(ids,['b']);
                    return {data:[{id:'b',raw_data:'legacy'}]};
                }
                assert.deepEqual(ids,['a','b']);
                return this;
            },
            range(a,b) { return {data:lines.slice(a,b+1)}; },
        };
    }};
    const result = await loadLedgerItems(db,'company',[
        {id:'a',voucher_type:'Sales'}, {id:'b',voucher_type:'Purchase'}, {id:'c',voucher_type:'Payment'},
    ]);
    assert.equal(result.stockEntries.length,1001);
    assert.equal(result.rawById.get('b'),'legacy');
});
