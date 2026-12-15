import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {annualComparison} from '../src/config/annualComparison.mjs'
import {chapters,watchUrl,videoId} from '../src/config/productDemo.mjs'

test('tour uses the real, on-demand Syncora recording throughout public pages',()=>{
    const home = readFileSync('dist/index.html','utf8')
    const json = JSON.parse(home.match(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/s)[1])
    const videos = json['@graph'].filter(node=>node['@type']==='VideoObject')
    assert.equal(videos.length,1)
    assert.equal(videos[0].duration,'PT9M8S')
    assert.equal(videos[0].embedUrl,'https://www.youtube-nocookie.com/embed/5AW6SpQydYE')
    assert.ok(home.includes(watchUrl))
    assert.doesNotMatch(home,/<iframe[^>]+youtube|syncora-minute\.mp4/)
    assert.deepEqual(chapters.map(([s])=>s),[0,14,40,139,185,231,275,353,401,526])
    for(const page of ['download','live-demo','hindi/stock-check','hindi/sales-report']){
        const html=readFileSync('dist/search-pages/'+page+'.html','utf8')
        assert.ok(html.includes(videoId),page)
        assert.doesNotMatch(html,/tour\.mp4/)
    }
})

test('calculator distinguishes twelve packs from the 365-day plan',()=>{
    assert.deepEqual(annualComparison(1),{packs:1908,annual:999,savings:909})
    assert.equal(annualComparison(20).savings,18180)
    for(const invalid of [0,1.5,21,NaN]) assert.throws(()=>annualComparison(invalid))
})
