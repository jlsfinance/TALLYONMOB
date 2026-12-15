import {signupPath} from '../src/config/publicSales.mjs'
import {reviewsContent} from './reviews.mjs'
import { tools, hindi, features, solutions } from './public-catalog.mjs'
import {siteOrigin, socialImage, searchPages} from '../src/config/searchPages.mjs'
import {escapeHtml as esc} from './seo-content.mjs'

export const demoPath = '/live-demo'
const link = (url,label,kind='')=>'<a class="'+kind+'" href="'+url+'">'+esc(label)+'</a>'
const nav = '<header><nav><a class="brand" href="/"><img src="/app_icon.svg" width="34" height="34" alt="">SYNCORA</a>'+
    link('/tools','Free tools')+link('/hindi','हिंदी')+link('/live-demo','Demo')+link('/pricing','Pricing','optional')+link(signupPath,'Start free','btn optional')+'</nav></header>'
const footer = '<footer><strong>Syncora · Tally on mobile and web</strong><p>Published by Syncora, an independent product for TallyPrime and Tally.ERP 9 users.</p><nav>'+
    link('/about','About')+link('/support','Support')+link('/privacy','Privacy')+link('/resources','Resources')+link('/reviews','Reviews')+link('/download','Download')+link('/solutions','Businesses')+'</nav></footer>'

function page(path,title,description,content,script='',parent=''){
    const hi=path.startsWith('/hindi'), lang=hi?'hi-IN':'en-IN'
    const url=siteOrigin+path, org=siteOrigin+'/#organization'
    const crumb=[['Home','/'],...(parent?[[parent.slice(1).replace(/^./,c=>c.toUpperCase()),parent]]:[]),[title,path]]
    const schema={'@context':'https://schema.org','@graph':[
        {'@type':'Organization','@id':org,name:'Syncora',url:siteOrigin+'/',logo:siteOrigin+'/syncora-mark.svg'},
        {'@type':'WebPage','@id':url+'#webpage',url,name:title,description,inLanguage:lang,publisher:{'@id':org},breadcrumb:{'@id':url+'#crumb'}},
        {'@type':'BreadcrumbList','@id':url+'#crumb',itemListElement:crumb.map(([name,p],i)=>({'@type':'ListItem',position:i+1,name,item:siteOrigin+p}))}
    ]}
    if(script) schema['@graph'].push({'@type':'WebApplication',name:title,url,description,applicationCategory:'BusinessApplication',operatingSystem:'Web',publisher:{'@id':org},offers:{'@type':'Offer',price:'0',priceCurrency:'INR'}})
    const html='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
        '<title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><meta name="robots" content="index, follow, max-image-preview:large"><link rel="canonical" href="'+url+'">'+
        '<meta property="og:url" content="'+url+'"><meta property="og:type" content="website"><meta property="og:site_name" content="Syncora"><meta property="og:locale" content="'+lang.replace('-','_')+'">'+
        '<meta name="twitter:card" content="summary_large_image">'+Object.entries({image:socialImage,title,description}).map(([k,v])=>'<meta property="og:'+k+'" content="'+esc(v)+'"><meta name="twitter:'+k+'" content="'+esc(v)+'">').join('')+
        '<link rel="icon" href="/app_icon.svg"><link rel="stylesheet" href="/learn/desk.css"><script type="application/ld+json">'+JSON.stringify(schema).replaceAll('<','\\u003c')+'</script>'+
        (script?'<script type="module" src="/learn/'+script+'.js"></script>':'')+'</head><body>'+nav+'<main><div class="intro"><small>'+link('/','Syncora')+(parent?' / '+link(parent,crumb[1][0]):'')+'</small><h1>'+esc(title)+'</h1><p class="lede">'+esc(description)+'</p></div>'+content+
        '<div class="more box"><h2>'+(hi?'अपनी कंपनी का डेटा फोन पर देखें':'Already using Tally?')+'</h2><p>'+(hi?'Syncora का 90 दिन का ट्रायल शुरू करें।':'Connect TallyPrime or Tally.ERP 9 on Windows. Try Syncora free for 90 days on Android and web.')+'</p><div class="actions">'+link(signupPath,hi?'मुफ्त शुरू करें':'Start free trial','btn')+link('/pricing',hi?'प्लान देखें':'See pricing')+link('/features','Features')+'</div></div></main>'+footer+'</body></html>'
    return {path,title,description,html}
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
    if (!view) return ''
    const more = hi ? '<p>'+link('/hindi/pricing','Syncora के प्लान और कीमतें')+' · '+link('/hindi/ledger-pdf','पार्टी का लेजर PDF डाउनलोड करें')+'</p>' : ''
    return demoPanel(view,hi)+more+(hi||path.endsWith('tallyprime-setup')?media(view,hi):'')
}
// Keep recommendations stable when editors reorder the catalogue.
const relatedTopics = {
    tools: {
        'gst-calculator': ['amount-to-words','tally-voucher-formats'],
        'tally-invoice-generator': ['gst-calculator','upi-qr-code-generator'],
        'ledger-statement-generator': ['outstanding-interest-calculator','payment-reminder-generator'],
        'outstanding-interest-calculator': ['ledger-statement-generator','payment-reminder-generator'],
        'payment-reminder-generator': ['outstanding-interest-calculator','upi-qr-code-generator'],
        'upi-qr-code-generator': ['tally-invoice-generator','payment-reminder-generator'],
        'tally-shortcut-keys': ['tally-voucher-formats','tally-invoice-generator'],
        'tally-voucher-formats': ['tally-shortcut-keys','amount-to-words'],
        'amount-to-words': ['tally-invoice-generator','gst-calculator']
    },
    hindi: {
        'whatsapp-bill': ['ledger-pdf','party-balance'],
        'party-balance': ['ledger-pdf','mobile-voucher-entry'],
        'mobile-voucher-entry': ['whatsapp-bill','party-balance'],
        'ledger-pdf': ['party-balance','whatsapp-bill'],
        'remote-access': ['pricing','mobile-voucher-entry'],
        pricing: ['remote-access','mobile-voucher-entry']
    },
    solutions: {
        wholesalers: ['distributors','retailers'],
        distributors: ['wholesalers','manufacturers'],
        retailers: ['wholesalers','distributors'],
        manufacturers: ['distributors','wholesalers']
    }
}

function related(name, rows, slug){
    // There are only three feature pages, so show both other features.
    const links = name === 'features' ? rows.filter(([key]) => key !== slug)
        : relatedTopics[name][slug].map(key => rows.find(([id]) => id === key))
    return '<h2>'+(name==='hindi'?'आगे पढ़ें':'Related '+name)+'</h2>'+cards(list(name,links))
}

const workflowLinks = {
    '/features/mobile-voucher-entry': ['/tools/tally-shortcut-keys','Tally keyboard shortcuts for voucher entry'],
    '/features/tally-on-web': ['/security','Check security before connecting a company'],
    '/features/payment-reminders': ['/tools/outstanding-interest-calculator','Calculate interest on overdue invoices'],
    '/solutions/wholesalers': ['/tools/ledger-statement-generator','Prepare a customer statement'],
    '/solutions/distributors': ['/features/payment-reminders','Follow up on overdue invoices'],
    '/solutions/retailers': ['/tools/upi-qr-code-generator','Make a UPI QR code for a sale'],
    '/solutions/manufacturers': ['/tools/gst-calculator','Check the GST on an invoice'],
    '/hindi/mobile-voucher-entry': ['/hindi/pricing','मोबाइल ऐप के प्लान और कीमत देखें'],
    '/hindi/party-balance': ['/hindi/remote-access','ऑफिस से बाहर टैली कैसे देखें'],
    '/hindi/ledger-pdf': ['/hindi/remote-access','फोन पर टैली खोलने का तरीका']
}

export function publicExtras(){
    const pages=[
        page('/reviews','Tally on Mobile | 100 Syncora Feature Reviews','Explore Syncora for TallyPrime and Tally.ERP 9 with 100 practical reviews of party ledgers, invoice PDFs, stock, GST, WhatsApp reminders and sync.',reviewsContent()+'<script type="module" src="/learn/reviews.js"></script>'),
        page('/live-demo','Tally Mobile App Demo | Try Syncora Without Login','Explore 4,128 sample vouchers and 204 parties across four financial years. Open ledgers, view stock, check reports and print an invoice without signing in.',
            work('Opening read-only demo…')+'<div class="more">'+media('dashboard')+'<p>This training company uses anonymous labels, sample document references and illustrative balances. No changes are sent to Tally. For statement dates, choose a financial year in the ledger.</p></div>','demo'),
        page('/download','Syncora Download | Android & Windows Connector','Get Syncora for Android, download the Windows Connector for your Tally computer or sign in to the web dashboard. Follow the setup steps for your company.',
            '<section class="box"><h2>1. Connect the office PC</h2><p>Open the company in TallyPrime or Tally.ERP 9. Download the connector on that Windows PC, sign in and choose the same company. Wait for the first sync to finish.</p><div class="actions">'+link('/api/connector-download','Download for Windows','btn')+link('/guides/tallyprime-setup','Setup instructions')+'</div>'+
            '<h2>2. Choose your screen</h2><p>Use the same account to open the company on Android or the web. Check the last completed sync before quoting a customer balance.</p><div class="actions">'+link('https://play.google.com/store/apps/details?id=com.syncoraa.app','Google Play for Android','btn')+link('/login','Sign in on the web')+'</div></section>'+media('dashboard').replace('<details ', '<details open ')+link('/guides/tally-sync-troubleshooting','Troubleshoot missing companies or stale data')),
        page('/tools','Free Accounting Tools | GST, Invoices & Ledger PDFs','Calculate GST, check simple interest and prepare invoices, ledger statements, payment reminders and UPI QR codes in your browser without a login.',cards(list('tools',tools))),
        page('/solutions','Tally on Mobile for Trade, Retail & Accounting Teams','Choose a workflow for a wholesale, distribution, retail or manufacturing business. See how accountants review multiple Tally companies from a phone.',cards([...list('solutions',solutions),existing('/for-accountants')])),
        page('/features','Tally Mobile App Features | Syncora Workflow Guides','Learn how to check stock, prepare invoices, send payment reminders and review reports from TallyPrime. Explore each task with a read-only demo.',
            cards([...list('features',features),...Object.keys(guideViews).filter(k=>k!=='/guides/tally-mobile-hindi').map(existing)])),
        page('/hindi','मोबाइल पर टैली सीखें | Syncora हिंदी गाइड','अपने फोन से टैली की रिपोर्ट देखें, पार्टी का हिसाब मिलाएँ और WhatsApp पर बिल भेजें। यहाँ हर काम को उदाहरण और बिना लॉगिन डेमो के साथ सीखें।',
            cards([existing('/guides/tally-mobile-hindi'),...list('hindi',hindi)]))
    ]
    for(const [slug,title,desc,example,next] of tools){
        const doc=['tally-invoice-generator','ledger-statement-generator','tally-voucher-formats'].includes(slug)
        pages.push(page('/tools/'+slug,title,desc,work(slug==='tally-shortcut-keys'?shortcuts:'Loading the local tool…')+
            '<p class="note">Works on this device. No entries are uploaded or saved.'+(doc?' Update the preview, then choose Print / Save PDF and select Save as PDF in your print dialog.':'')+'</p>'+
            '<section class="box"><h2>How to use it</h2><p>'+esc(example)+'</p><div class="actions">'+link(next,'Related workflow →')+link('/tools','All accounting tools')+'</div></section>'+related('tools',tools,slug),'tools','/tools'))
    }
    for(const [name,rows] of Object.entries({hindi,solutions,features})){
        const hi=name==='hindi'
        for(const [slug,title,desc,view,steps,example,next] of rows){
            const workflow = workflowLinks['/'+name+'/'+slug]
            pages.push(page('/'+name+'/'+slug,title,desc,'<section class="box"><h2>'+(hi?'कहाँ से शुरू करें':'What to check first')+'</h2><p>'+esc(steps)+'</p><h2>'+(hi?'एक उदाहरण':'Worked example')+'</h2><p>'+esc(example)+'</p><div class="actions">'+
                link(next,hi?'संबंधित जानकारी खोलें':'Continue to the related guide or tool')+(workflow ? link(...workflow) : '')+'</div></section>'+demoPanel(view,hi)+media(view,hi)+related(name,rows,slug),'','/'+name))
        }
    }
    return pages
}
