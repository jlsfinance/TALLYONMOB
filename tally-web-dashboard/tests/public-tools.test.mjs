import { test } from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {discountedLine,reconcileBalance,tax,words,simpleInterest,upi} from '../public/learn/maths.js'
import {publicExtras,guideViews} from '../scripts/public-extras.mjs'
import {gzipSync} from 'node:zlib'

test('inclusive and exclusive GST keep the rounded rupee totals consistent',()=>{
    assert.deepEqual(tax(118000,18,true),{taxable:100000,gst:18000,total:118000})
    assert.deepEqual(tax(100000,18,false),{taxable:100000,gst:18000,total:118000})
    for(const p of [0,1,155,1099,987654321])for(const rate of [0,0.25,5,12,18,28]){
        const a=tax(p,rate,true)
        assert.equal(a.taxable+a.gst,p)
        assert.equal(tax(p,rate,false).taxable,p)
    }
})
test('Indian numbering and simple interest retain paise',()=>{
    assert.equal(words(12500050),'Indian rupees one lakh twenty five thousand and fifty paise only')
    assert.equal(words(1000000001),'Indian rupees one crore and one paisa only')
    assert.equal(words(101),'Indian rupee one and one paisa only')
    assert.equal(simpleInterest(1000000,12,30),9863)
})
test('UPI code validates the amount and encodes the payee as one value',()=>{
    const uri=new URL(upi('test@demo','A & B',3951))
    assert.equal(uri.searchParams.get('pn'),'A & B')
    assert.equal(uri.searchParams.get('am'),'39.51')
    assert.throws(()=>upi('bad','Example',900))
    assert.throws(()=>upi('test@demo','Example',0))
})
test('read-only snapshot carries only numeric transactions and balanced group totals',()=>{
    const data=JSON.parse(readFileSync('public/learn/company.json','utf8'))
    assert.deepEqual(Object.keys(data),['rows','stock','totals'])
    assert.equal(data.rows.length,4128)
    assert.equal(new Set(data.rows.map(row=>row[2]).filter(Boolean)).size,204)
    assert.equal(new Set(data.rows.map(row=>Math.floor((row[0]-400)/10000))).size,4)
    assert.ok([data.rows,data.stock].flat(Infinity).every(Number.isFinite))
    assert.deepEqual(Object.keys(data.totals).sort(),['Bank Accounts','Cash-in-Hand','Current Liabilities','Duties & Taxes','Indirect Expenses','Purchase Accounts','Sales Accounts','Sundry Creditors','Sundry Debtors'])
    assert.equal(Object.values(data.totals).reduce((a,b)=>a+b,0),0)
    for(const bit of [1,2,4,8])assert.ok(data.rows.some(r=>r[4]&bit))
})
test('each public tool and guide has a crawlable route and available media',()=>{
    const sitemap=readFileSync('dist/sitemap.xml','utf8')
    const pages=publicExtras()
    assert.ok(pages.length>=28)
    for(const {path,html} of pages){
        assert.ok(sitemap.includes('https://tallyonmob.com'+path+'</loc>'),path)
        for(const [,file] of html.matchAll(/(?:src|poster|href)="(\/learn\/[^"]+)"/g))assert.ok(existsSync('dist'+file),file)
    }
    for(const [path,view] of Object.entries(guideViews)){
        const html=readFileSync('dist/search-pages'+path+'.html','utf8')
        assert.ok(html.includes('/live-demo?view='+view),path)
    }
    assert.ok(existsSync('dist/learn/qr.js'))
    const home=readFileSync('dist/index.html','utf8')
    const client=home.match(/import\("\/(assets\/landing-client-[^"]+\.js)"\)/)[1]
    assert.ok(gzipSync(readFileSync('dist/'+client)).length<150000)
    assert.ok(!home.includes('/learn/company.json'))
})

test('line discount precedes GST, and inclusive prices keep their total',()=>{
    assert.deepEqual(discountedLine(50000,2,10,5,false),{gross:100000,discount:10000,taxable:90000,gst:4500,total:94500})
    assert.equal(discountedLine(50000,2,10,5,true).total,90000)
    assert.equal(discountedLine(27557,2,3,0,false).total,53461)
    assert.equal(discountedLine(100,1,100,18,false).total,0)
    assert.throws(()=>discountedLine(1234,1,101,5,true))
})
test('debit is positive and credit is negative in closing reconciliation',()=>{
    assert.deepEqual(reconcileBalance(840000,3000000,1200000,2600000),{expected:2640000,difference:-40000})
    assert.deepEqual(reconcileBalance(-200,100,300,-400),{expected:-400,difference:0})
})
