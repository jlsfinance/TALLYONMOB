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
