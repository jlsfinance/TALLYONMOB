import test from 'node:test';
import assert from 'node:assert/strict';
import {orderTotal,visitReport} from '../src/lib/fieldVisits.mjs';

test('orders use paise per line and reject invalid quantities',()=>{
    const row={item:'Tiles',price:'122.45',qty:'2'};
    assert.equal(orderTotal([row,{...row,qty:'1'}]),367.35);
    for (const patch of [{qty:'0'},{price:''},{qty:'-2'},{item:' '},{price:'NaN'}])
        assert.throws(()=>orderTotal([{...row,...patch}]));
});
test('visit CSV preserves visits without orders and escapes spreadsheet cells',()=>{
    const csv=visitReport([{party:'=1+1',notes:'A,"B"\nC',lines:[]},
        {party:'C',lines:[{item:'Item',qty:3,price:2}]}],'Store');
    assert.equal(csv.split('\r\n').length,3);
    assert.ok(csv.includes("'=1+1") && csv.includes('A,""B"" C') && csv.includes('"6.00"'));
});
