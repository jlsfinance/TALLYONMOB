import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const html=readFileSync('dist/learn/measure.html','utf8')
const code=html.split('<script>')[1].split('</script>')[0]
const origin='https://tallyonmob.com'
function setup(choice='yes',host=origin){
    const parent={}, tags=[]
    let handle
    const window={parent,addEventListener(type,fn){if(type==='message') handle=fn}}
    vm.runInNewContext(code,{window, location:{origin:host},localStorage:{getItem:()=>choice},
        document:{createElement:()=>({}),head:{append:tag=>tags.push(tag)}}})
    const send=(event,path='/',source=parent,metric)=>handle?.({source,origin,data:{event,path,metric,email:'private@example.com',referrer:'https://host/?otp=1234'}})
    return {send,tags,events:()=>Array.from(window.dataLayer||[],args=>Array.from(args))}
}
test('GA4 is opt-in, production only and rejects unknown events and private routes',()=>{
    for(const ctx of [setup('no'),setup(null),setup('yes','http://localhost'),setup('yes','https://test.vercel.app')]){
        ctx.send('page_view');ctx.send('sign_up')
        assert.equal(ctx.tags.length,0)
    }
    const ctx=setup()
    ctx.send('unknown');ctx.send('page_view','/invoice/abc');ctx.send('page_view','/login');ctx.send('page_view','/',{})
    assert.equal(ctx.tags.length,0)
})
test('GA4 event payload contains no contact, query, receipt or authentication fields',()=>{
    const ctx=setup()
    const events=['page_view','connector_download_click','trial_cta_click','demo_open','embedded_demo_open']
    for(const name of events)ctx.send(name,'/download')
    assert.equal(ctx.tags.length,1)
    assert.match(ctx.tags[0].src,/G-B5VXQ00RV6$/)
    assert.deepEqual(ctx.events().filter(([name])=>name==='event').map(e=>e[1]),events)
    const signup=setup()
    signup.send('sign_up','/dashboard?token=123')
    assert.equal(signup.events().at(-1)[2].method,'email')
    assert.doesNotMatch(JSON.stringify([...ctx.events(),...signup.events()]),/private@|otp=|token=|dashboard/)
})
test('the app shell has no global marketing tag and the measurement frame is excluded from indexing',()=>{
    assert.match(html,/noindex/)
    assert.doesNotMatch(readFileSync('dist/app-shell.html','utf8'),/googletagmanager|syncora\.analytics\.v1|G-B5VXQ00RV6/)
    assert.match(readFileSync('dist/index.html','utf8'),/syncora\.analytics\.v1/)
})

test('public vitals accept only bounded event names and numeric values, without attribution',()=>{
    const ctx=setup()
    const report=(metric, path='/pricing')=>ctx.send('web_vital',path,undefined,metric)
    const lcp={name:'LCP',rating:'good',value:1321.7,entries:[{url:'secret'}]}
    report(lcp,'/invoice/customer')
    for (const bad of [null,{...lcp,name:'email'},{...lcp,rating:'private'},{...lcp,value:NaN},{...lcp,value:-1}]) report(bad)
    assert.equal(ctx.tags.length,0)
    const declined=setup('no')
    declined.send('web_vital','/',undefined,lcp)
    assert.equal(declined.tags.length,0)
    report(lcp)
    report({name:'CLS',value:0.123,rating:'needs-improvement'})
    report({name:'INP',value:670,rating:'poor'})
    assert.deepEqual(ctx.events().filter(a=>a[0]==='event').map(a=>[a[1],a[2].value]),
        [['cwv_lcp_good',1322],['cwv_cls_needs_improvement',123],['cwv_inp_poor',670]])
    assert.doesNotMatch(JSON.stringify(ctx.events()),/secret|private@|otp=/)
})
