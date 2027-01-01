import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pickReviews} from '../src/config/reviewRotation.mjs'
import reviews from '../src/config/reviews.json' with {type:'json'}

test('four topics per visit, full coverage and no immediate repeats across cycles', () => {
    let state = 'broken', last = []
    const storage = {getItem:()=>state, setItem:(_,v)=>{state=v}}
    for(let pass=0;pass<8;pass++){
        const seen = new Set()
        for(let i=0;i<25;i++){
            const batch = pickReviews(reviews,storage)
            assert.equal(new Set(batch.map(r=>r.label)).size,4)
            for(const r of batch){
                assert.ok(!last.includes(r))
                seen.add(r.title)
            }
            last=batch
        }
        assert.equal(seen.size,100)
    }
    assert.equal(pickReviews(reviews,undefined).length,4)
})

test('review directory is public, crawlable and separate from customer ratings',()=>{
    const html = readFileSync('dist/search-pages/reviews.html','utf8')
    const sitemap = readFileSync('dist/sitemap.xml','utf8')
    assert.equal(html.match(/data-review=/g).length,100)
    assert.equal(new Set(reviews.map(r=>r.text)).size,100)
    for(const r of reviews) assert.ok(sitemap.includes(r.link+'</loc>'),r.link)
    assert.match(html,/rel="canonical" href="https:\/\/tallyonmob.com\/reviews"/)
    assert.doesNotMatch(html,/aggregateRating|reviewRating/)
})

test('each published quote has a scoped receipt badge and the correct page placement',async()=>{
    const {reviews:customers, badge, disclosure} = await import('../src/config/customerReviews.mjs');
    assert.equal(new Set(customers.map(r=>r.id)).size,20);
    assert.equal(customers.filter(r=>r.rating===4).length,4);
    const home=[1,2,3,5,7,10,11,13,16,17,19,20];
    for (const [path,ids] of Object.entries({
        index:home, syncora:home, reviews:customers.map(r=>r.id), pricing:[13,17,18],
        'guides/tally-whatsapp-automation':[3,9], 'guides/tally-invoice-pdf-on-mobile':[3,7],
        'for-accountants':[11,20], 'for-salesmen':[16],
    })) {
        const html=readFileSync(path==='index'?'dist/index.html':'dist/search-pages/'+path+'.html','utf8');
        assert.deepEqual([...html.matchAll(/data-customer="(\d+)"/g)].map(m=>Number(m[1])),ids,path);
        assert.equal(html.split(badge).length-1,ids.length,path);
        assert.ok(html.includes(disclosure),path);
        assert.doesNotMatch(html,/aggregateRating|reviewRating|no customer reviews approved/i);
        for(const id of ids) {
            const customer=customers.find(c=>c.id===id);
            assert.ok(html.includes(customer.name) && html.includes(customer.city),path);
        }
    }
});
