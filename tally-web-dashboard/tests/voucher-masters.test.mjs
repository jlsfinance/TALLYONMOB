import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryGroups, searchMasters, loadEntryMasters } from '../src/lib/voucherMasters.mjs';

test('entry picker follows nested Tally groups and stops at cycles', () => {
    const groups = [
        ['Local', 'Route'], ['Route', 'Sundry Debtors'], ['Suppliers', 'Sundry Creditors'],
        ['Current', 'Bank Accounts'], ['Retail', 'Sales Accounts'], ['Imports', 'Purchase Accounts'],
        ['A', 'B'], ['B', 'A']
    ].map(([name, parent_group]) => ({name, parent_group}));
    const rows = ['local ', 'Suppliers', 'Current', 'Retail', 'Imports', 'A'].map((parent, id) => ({name: 'Ledger ' + id, parent}));
    const result = entryGroups([...rows, {name:'Old', parent:'Local', is_deleted:true}], groups);
    assert.deepEqual(result, {parties:rows.slice(0,2), cash:[rows[2]], sales:[rows[3]], purchase:[rows[4]]});
    assert.deepEqual(searchMasters(rows, 'ledger 5'), [rows[5]]);
});

test('search handles joined names and ranks exact matches above aliases', () => {
    const rows = [{name:'Shop',alias:'Example Ram'}, {name:'ExampleRam Store'}, {name:'Example-Ram'}];
    assert.deepEqual(searchMasters(rows, 'example ram'), [rows[2],rows[1],rows[0]]);
});

test('entry masters load the second page for the same company and skip deleted rows', async () => {
    const rows = Array.from({length:1002}, (_,i) => ({name:'Shop '+i,is_deleted:i===1000}));
    const query = {
        from(table) { assert.equal(table,'ledgers'); return this; },
        select() { return this; },
        eq(field,value) { assert.deepEqual([field,value], ['company_id','demo']); return this; },
        order() { return this; },
        range(start,end) { return {data:rows.slice(start,end+1)}; }
    };
    const result = await loadEntryMasters(query,'demo','ledgers');
    assert.equal(result.length,1001);
    assert.deepEqual(searchMasters(result,'Shop 1001'),[rows[1001]]);
});
