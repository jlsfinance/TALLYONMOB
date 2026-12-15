import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const html=readFileSync('dist/learn/measure.html','utf8')
const code=html.split('<script>')[1].split('</script>')[0]
const origin='https://tallyonmob.com'
function setup(choice='yes',host=origin){
    const parent={}, tags=[], locations=[]
    let handle
    const window={parent,addEventListener(type,fn){if(type==='message') handle=fn}}
    vm.runInNewContext(code,{window, history:{replaceState:(_, __, path)=>locations.push(path)}, location:{origin:host},localStorage:{getItem:()=>choice},
        document:{createElement:()=>({}),head:{append:tag=>tags.push(tag)}}})
    const send=(event,path='/',source=parent)=>handle?.({source,origin,data:{event,path,email:'private@example.com',referrer:'https://host/?otp=1234'}})
    return {send,tags,locations,events:()=>Array.from(window.dataLayer||[],args=>Array.from(args))}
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
    const events=['page_view','connector_download_click','trial_cta_click','whatsapp_inquiry_click','demo_open','embedded_demo_open']
    for(const name of events)ctx.send(name,'/download')
    assert.equal(ctx.tags.length,1)
    assert.match(ctx.tags[0].src,/G-B5VXQ00RV6$/)
    assert.deepEqual(ctx.events().filter(([name])=>name==='event').map(e=>e[1]),events.slice(1))
    ctx.send('page_view','/download')
    const configs=ctx.events().filter(([op])=>op==='config')
    assert.equal(configs.length,1)
    assert.equal(configs[0][2].send_page_view,true)
    assert.deepEqual(ctx.locations,['/download'])
    assert.equal(ctx.events().filter(([,name])=>name==='page_view').length,0)
    assert.equal(ctx.events().find(([,name])=>name==='connector_download_click')[2].page_location,origin+'/download')
    const signup=setup()
    signup.send('sign_up','/dashboard?token=123')
    assert.deepEqual(signup.locations,['/login'])
    assert.equal(signup.events().find(([op])=>op==='config')[2].send_page_view,false)
    assert.equal(signup.events().at(-1)[2].method,'email')
    assert.doesNotMatch(JSON.stringify([...ctx.events(),...signup.events()]),/private@|otp=|token=|dashboard/)
})
test('video and confirmed subscription events are consent gated and carry no private path',()=>{
    const yes=setup(), no=setup('no')
    for(const ctx of [yes,no]){
        ctx.send('paid_subscription','/subscription/payment-result?checkout=secret')
        ctx.send('video_demo_click','/')
    }
    assert.equal(no.tags.length,0)
    assert.deepEqual(yes.events().filter(([op])=>op==='event').map(([,name])=>name),['paid_subscription','video_demo_click'])
    assert.doesNotMatch(JSON.stringify(yes.events()),/secret|checkout|private@/)
})

test('the app shell has no global marketing tag and the measurement frame is excluded from indexing',()=>{
    assert.match(html,/noindex/)
    assert.doesNotMatch(readFileSync('dist/app-shell.html','utf8'),/googletagmanager|syncora\.analytics\.v1|G-B5VXQ00RV6/)
    assert.match(readFileSync('dist/index.html','utf8'),/syncora\.analytics\.v1/)
})

test('only intentional trial and WhatsApp lead clicks produce anonymous intent events', () => {
    const events = []
    const doc = {}
    vm.runInNewContext(readFileSync('scripts/public-events.js','utf8'),{
        URL, location:{origin, pathname:'/pricing'},
        document:{addEventListener:(type,listener)=>doc[type]=listener},
        window:{dispatchEvent:e=>events.push(e.detail)},
        CustomEvent:class {constructor(_,init){this.detail=init.detail}}
    })
    function click(href,inquiry){
        doc.click({target:{closest:()=>({href,dataset:{inquiry}})}})
    }
    click(origin+'/login')
    click('https://example.com/?test=secret','demo')
    click('https://wa.me/123')
    click(origin+'/login?mode=signup')
    click('https://wa.me/123?text=secret','pricing')
    assert.equal(JSON.stringify(events),JSON.stringify([{name:'trial_cta_click'},{name:'whatsapp_inquiry_click'}]))
})
test('public trial links open registration, leaving ordinary login separate', () => {
    const pages = ['index','search-pages/pricing','search-pages/hindi/pricing','search-pages/live-demo',
        'search-pages/vs/bizanalyst','search-pages/guides/tally-mobile-hindi','search-pages/resources']
    for (const page of pages) {
        const html = readFileSync('dist/'+page+'.html','utf8')
        assert.match(html,/href="\/login\?mode=signup"/,page)
        assert.doesNotMatch(html,/href="\/login"[^>]*>\s*Start (free|90)/i,page)
    }
    assert.match(readFileSync('dist/index.html','utf8'),/href="\/login"[^>]*>Sign in/)
})
