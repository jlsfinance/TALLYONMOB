import { guideDirectory, guideIndex } from '../src/config/guideDirectory.mjs'
import {reviewsContent} from './reviews.mjs'
import { tools, hindi, features, solutions } from './public-catalog.mjs'
import {siteOrigin, socialImage, searchPages} from '../src/config/searchPages.mjs'
import {escapeHtml as esc} from './seo-content.mjs'

export const demoPath = '/live-demo'
const link = (url,label,kind='')=>'<a class="'+kind+'" href="'+url+'">'+esc(label)+'</a>'
const nav = '<header><nav><a class="brand" href="/"><img src="/app_icon.svg" width="34" height="34" alt=""><img src="/syncora-wordmark.svg" width="86" height="18" alt="Syncora" class="desk-logo"></a>'+
    link('/live-demo','Demo')+link('/download','Download','optional')+link('/pricing','Pricing')+link('/support','Support','optional')+link('/tools','Tools','optional')+link('/hindi','हिंदी')+link('/login','Start free','btn optional')+'</nav></header>'
const footer = '<footer><strong>Syncora · Tally on mobile and web</strong><p>Published by Syncora, an independent product for TallyPrime and Tally.ERP 9 users.</p><nav>'+
    link('/about','About')+link('/support','Support')+link('/privacy','Privacy')+link('/guides','Tally guides')+link('/resources','Resources')+link('/reviews','Reviews')+link('/download','Download')+link('/solutions','Businesses')+'</nav></footer>'

function page(path,title,description,content,script='',parent=''){
    const hi=path.startsWith('/hindi'), lang=hi?'hi-IN':'en-IN'
    const url=siteOrigin+path, org=siteOrigin+'/#organization'
    const crumb=[['Home','/'],...(parent?[[parent.slice(1).replace(/^./,c=>c.toUpperCase()),parent]]:[]),[title,path]]
    const schema={'@context':'https://schema.org','@graph':[
        {'@type':'Organization','@id':org,name:'Syncora',url:siteOrigin+'/',logo:siteOrigin+'/syncora-mark.svg'},
        {'@type':'WebPage','@id':url+'#webpage',url,name:title,description,inLanguage:lang,publisher:{'@id':org},breadcrumb:{'@id':url+'#crumb'}},
        {'@type':'BreadcrumbList','@id':url+'#crumb',itemListElement:crumb.map(([name,p],i)=>({'@type':'ListItem',position:i+1,name,item:siteOrigin+p}))}
    ]}
    if(path==='/guides') {
        const collection = schema['@graph'][1]
        collection['@type']='CollectionPage'
        const guides = Object.entries(searchPages).filter(([href])=>href.startsWith('/guides/'))
            .sort(([a],[b])=>content.indexOf('href="'+a+'"')-content.indexOf('href="'+b+'"'))
        collection.mainEntity = {'@type':'ItemList',numberOfItems:guides.length,
            itemListElement:guides.map(([href,[name]],i)=>({'@type':'ListItem',position:i+1,name,url:siteOrigin+href}))}
    }
    if(script) schema['@graph'].push({'@type':'WebApplication',name:title,url,description,applicationCategory:'BusinessApplication',operatingSystem:'Web',publisher:{'@id':org},offers:{'@type':'Offer',price:'0',priceCurrency:'INR'}})
    const html='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
        '<title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><meta name="robots" content="index, follow, max-image-preview:large"><link rel="canonical" href="'+url+'">'+
        '<meta property="og:url" content="'+url+'"><meta property="og:type" content="website"><meta property="og:site_name" content="Syncora"><meta property="og:locale" content="'+lang.replace('-','_')+'">'+
        '<meta name="twitter:card" content="summary_large_image">'+Object.entries({image:socialImage,title,description}).map(([k,v])=>'<meta property="og:'+k+'" content="'+esc(v)+'"><meta name="twitter:'+k+'" content="'+esc(v)+'">').join('')+
        '<link rel="icon" href="/app_icon.svg"><link rel="stylesheet" href="/learn/desk.css"><script type="application/ld+json">'+JSON.stringify(schema).replaceAll('<','\\u003c')+'</script>'+
        (script?'<script type="module" src="/learn/'+script+'.js"></script>':'')+'</head><body>'+nav+'<main><div class="intro"><small>'+link('/','Syncora')+(parent?' / '+link(parent,crumb[1][0]):'')+'</small><h1>'+esc(title)+'</h1><p class="lede">'+esc(description)+'</p></div>'+content+
        '<div class="more box"><h2>'+(hi?'अपनी कंपनी का डेटा फोन पर देखें':'Already using Tally?')+'</h2><p>'+(hi?'Syncora का 90 दिन का ट्रायल शुरू करें।':'Connect TallyPrime or Tally.ERP 9 on Windows. Try Syncora free for 90 days on Android and web.')+'</p><div class="actions">'+link('/login',hi?'मुफ्त शुरू करें':'Start free trial','btn')+link('/pricing',hi?'प्लान देखें':'See pricing')+link('/features','Features')+link('/security',hi?'Security':'Data security')+'</div></div></main>'+footer+'</body></html>'
    return {path,title,description,html:path==='/features'?html.replace('</main>',guideDirectory+'</main>'):html}
}
function cards(items){
    return '<div class="grid">'+items.map(([url,title,desc])=>'<a class="tile" href="'+url+'">'+esc(title)+'<span>'+esc(desc)+'</span><b>Open →</b></a>').join('')+'</div>'
}
const existing=path=>[path,...searchPages[path]]
const list=(key,rows)=>rows.map(([slug,title,desc])=>['/'+key+'/'+slug,title,desc])
const shortcuts='<label>Filter by task or key<input type="search" placeholder="Try Receipt or F6"></label><output aria-live="polite"></output><table><thead><tr><th>Voucher</th><th>Key</th></tr></thead><tbody>'+
    ['Contra','Payment','Receipt','Journal','Sales','Purchase'].map((name,i)=>'<tr><td>'+name+'</td><td><kbd>F'+(4+i)+'</kbd></td></tr>').join('')+'</tbody></table><p>'+link('https://help.tallysolutions.com/keyboard-shortcuts-tally-prime/','TallyHelp keyboard reference')+'</p>'
const work = text=>'<section class="box" id="workspace">'+text+'</section>'
export function demoPanel(view,hi=false){
    return '<details style="margin:18px 0;padding:16px;border:1px solid #b7cbdd;border-radius:14px"><summary style="cursor:pointer;font-weight:650">'+(hi?'यहाँ डेमो चलाकर देखें':'Try this with sample data')+'</summary>'+
        '<iframe loading="lazy" title="Read-only sample company" style="margin:12px 0;width:100%;height:620px;border:0" src="/live-demo?view='+view+'"></iframe>'+
        link('/live-demo?view='+view,hi?'पूरा डेमो खोलें':'Open full demo')+'</details>'
}
function media(view,hi=false){
    return '<details id="tour"><summary>'+(hi?'स्क्रीनशॉट और डेमो वीडियो':'View screenshot and guided tour')+'</summary><figure><img loading="lazy" width="960" height="660" src="/learn/'+view+'.png" alt="Syncora demo · '+view+'"></figure>'+
        '<video controls playsinline preload="none" width="960" height="660" aria-label="Syncora sample walkthrough" poster="/learn/'+view+'.png"><source src="/learn/tour.mp4" type="video/mp4"></video>'+
        '<p>'+(hi?'वीडियो में पहले डैशबोर्ड, फिर पार्टी का लेजर, बिक्री बिल और स्टॉक दिखाया गया है। यह नमूना कंपनी है।':'The silent tour explains Windows setup and sign-in, opens the dashboard, checks a party ledger, opens a sales invoice and reviews stock. All data is illustrative.')+'</p></details>'
}
export const guideViews={
    '/product-overview':'dashboard','/for-accountants':'balance','/guides/tallyprime-setup':'dashboard',
    '/guides/tally-ledger-on-mobile':'ledger','/guides/tally-outstanding-on-mobile':'ledger',
    '/guides/tally-invoice-pdf-on-mobile':'sales','/guides/tally-stock-on-mobile':'stock',
    '/guides/tally-reports-on-mobile':'profit','/guides/tally-whatsapp-automation':'sales',
    '/guides/tally-mobile-hindi':'dashboard','/guides/tally-erp-9-on-mobile':'all'
}
export function guideExtras(path){
    const hi=path.endsWith('-hindi')
    const view=guideViews[path]
    return view?demoPanel(view,hi)+(hi||path.endsWith('tallyprime-setup')?media(view,hi):''):''
}
function related(name, rows, index){
    const links=[rows[(index+1)%rows.length], rows[(index+rows.length-1)%rows.length]]
    return '<h2>'+(name==='hindi'?'आगे पढ़ें':'Related '+name)+'</h2>'+cards(list(name,links))
}

export function publicExtras(){
    const pages=[
        page('/guides','Tally on Mobile Guides | Syncora','Connect TallyPrime or Tally.ERP 9 to your phone, find vouchers, check GST and stock reports or follow up on overdue invoices with Syncora.',guideIndex+
            Object.entries(searchPages).filter(([path])=>path.startsWith('/guides/') && !guideDirectory.includes('"'+path+'"')).map(([path,[title]])=>'<p>'+link(path,title)+'</p>').join('')),
        page('/reviews','Tally on Mobile | Syncora Feature Walkthroughs','Explore Syncora for TallyPrime and Tally.ERP 9 with practical walkthroughs of party ledgers, invoice PDFs, stock, GST, WhatsApp reminders and sync.',reviewsContent()+'<script type="module" src="/learn/reviews.js"></script>'),
        page('/live-demo','Tally Mobile App Demo | Try Syncora Without Login','Explore 4,128 sample vouchers and 204 parties across four financial years. Open ledgers, view stock, check reports and print an invoice without signing in.',
            work('Opening read-only demo…')+'<div class="more">'+media('dashboard')+'<p>This training company uses anonymous labels, sample document references and illustrative balances. No changes are sent to Tally. For statement dates, choose a financial year in the ledger.</p></div>','demo'),
        page('/download','Syncora Download | Windows Connector & Mobile Setup','Download the Syncora Windows connector for TallyPrime or Tally.ERP 9 and open your synced company in a browser on Android or iPhone.',
            '<section class="box"><h2>1. Connect the office PC</h2><p>Open the company in TallyPrime or Tally.ERP 9. Download the connector on that Windows PC, sign in and choose the same company. Wait for the first sync to finish.</p><div class="actions">'+link('/api/connector-download','Download for Windows','btn')+link('/guides/tallyprime-setup','Setup instructions')+'</div>'+
            '<h2 id="mobile">2. Open Syncora on your phone</h2><p>Sign in with the same account and select your company. Check the last sync time before quoting a balance.</p><div class="actions">'+link('/login','Open web app','btn')+link('/live-demo','Try sample data')+'</div><h3>Keep it on your home screen</h3><p>On Android, open the site in Chrome and choose Add to Home screen from the menu. On iPhone, open it in Safari, tap Share, then Add to Home Screen.</p></section>'+media('dashboard').replace('<details ', '<details open ')+link('/guides/tally-sync-troubleshooting','Troubleshoot missing companies or stale data')),
        page('/tools','Free Accounting Tools | GST, Invoices & Ledger PDFs','Calculate GST, check simple interest and prepare invoices, ledger statements, payment reminders and UPI QR codes in your browser without a login.',cards(list('tools',tools))),
        page('/solutions','Tally on Mobile for Trade, Retail & Accounting Teams','Choose a workflow for a wholesale, distribution, retail or manufacturing business. See how accountants review multiple Tally companies from a phone.',cards([...list('solutions',solutions),existing('/for-accountants')])),
        page('/features','Tally Mobile App Features | Syncora Workflow Guides','Learn how to check stock, prepare invoices, send payment reminders and review reports from TallyPrime. Explore each task with a read-only demo.',
            cards([...list('features',features),...Object.keys(guideViews).filter(k=>k!=='/guides/tally-mobile-hindi').map(existing)])),
        page('/hindi','मोबाइल पर टैली सीखें | Syncora हिंदी गाइड','अपने फोन से टैली की रिपोर्ट देखें, पार्टी का हिसाब मिलाएँ और WhatsApp पर बिल भेजें। यहाँ हर काम को उदाहरण और बिना लॉगिन डेमो के साथ सीखें।',
            cards([existing('/guides/tally-mobile-hindi'),...list('hindi',hindi)]))
    ]
    for(const [index,[slug,title,desc,example,next]] of tools.entries()){
        const doc=['tally-invoice-generator','ledger-statement-generator','tally-voucher-formats'].includes(slug)
        pages.push(page('/tools/'+slug,title,desc,work(slug==='tally-shortcut-keys'?shortcuts:'Loading the local tool…')+
            '<p class="note">Works on this device. No entries are uploaded or saved.'+(doc?' Update the preview, then choose Print / Save PDF and select Save as PDF in your print dialog.':'')+'</p>'+
            '<section class="box"><h2>How to use it</h2><p>'+esc(example)+'</p><div class="actions">'+link(next,'Related workflow →')+link('/tools','All accounting tools')+'</div></section>'+related('tools',tools,index),'tools','/tools'))
    }
    for(const [name,rows] of Object.entries({hindi,solutions,features})){
        const hi=name==='hindi'
        for(const [index,[slug,title,desc,view,steps,example,next]] of rows.entries()){
            pages.push(page('/'+name+'/'+slug,title,desc,'<section class="box"><h2>'+(hi?'कहाँ से शुरू करें':'What to check first')+'</h2><p>'+esc(steps)+'</p><h2>'+(hi?'एक उदाहरण':'Worked example')+'</h2><p>'+esc(example)+'</p><div class="actions">'+
                link(next,hi?'संबंधित जानकारी खोलें':'Continue to the related guide or tool')+'</div></section>'+demoPanel(view,hi)+media(view,hi)+related(name,rows,index),'','/'+name))
        }
    }
    return pages
}
