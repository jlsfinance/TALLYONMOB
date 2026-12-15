import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {orderPreview,demoBooking} from '../src/config/tradeDemo.mjs'

test('sample invoice, partial receipt and stock use the same order without double-counting',()=>{
    const expected={bill:1000000,paid:500000,due:500000,remaining:30}
    for(let i=0;i<3;i++)assert.deepEqual(orderPreview('10','1000','5000'),expected)
    assert.deepEqual(orderPreview('40','0.01','0.40'),{bill:40,paid:40,due:0,remaining:0})
    assert.equal(orderPreview('2','100.01').due,20002)
})
test('sale demo rejects impossible quantities, rates and receipts',()=>{
    for(const input of [['0','1'],['41','1'],['-1','100'],['3','0'],['1','4.999'],['2','1','2.01'],['1','10','-1'],['1','10','']]){
        assert.ok(orderPreview(...input).error)
    }
})
test('WhatsApp time requests use India time, reject Sunday, past or invalid dates and unsupported slots',()=>{
    const now=new Date('2026-12-15T05:01:00Z')
    assert.match(demoBooking('2026-12-15','12:00',now),/12:00 IST/)
    for(const [date,time] of [['2026-12-15','10:30'],['2026-12-20','15:00'],['2027-02-30','10:30'],['2026-12-16','21:00']])assert.equal(demoBooking(date,time,now),null)
})
test('public pricing preserves plan checkout and contact uses its dedicated entry',()=>{
    const read=p=>readFileSync('dist/search-pages/'+p+'.html','utf8')
    assert.match(read('pricing'),/pricing\?plans=1/)
    assert.match(read('contact'),/\/assets\/contact-[\w-]+\.js/)
    assert.doesNotMatch(read('contact'),/<script[^>]+src="\/assets\/index-/)
    assert.match(read('tools/discount-calculator'),/Discount Calculator/)
})
