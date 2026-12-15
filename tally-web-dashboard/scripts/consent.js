// Only the prerendered public site loads this script. Keep GA outside the app.
(() => {
    if (location.origin !== 'https://tallyonmob.com' || window.top !== window ||
        window.Capacitor?.isNativePlatform?.() || /[?&#](code|token_hash|access_token|refresh_token|companyId|type)=/.test(location.search + location.hash)) return
    const key = 'syncora.analytics.v1'
    let choice
    try {
        if (['/', '/syncora'].includes(location.pathname) && Object.keys(localStorage).some(k=>/^sb-.*-auth-token$/.test(k))) return
        choice = localStorage.getItem(key)
    } catch { return }

    const host = document.createElement('div')
    host.className = 'syncora-consent'
    const ui = host.attachShadow({mode:'open'})
    ui.innerHTML = `<style>
        :host{display:block;color:#162940;font:14px/1.45 system-ui;text-align:center}
        button{cursor:pointer;font:inherit;font-weight:600;padding:10px 15px;border-radius:11px;color:#1749b9;border:1px solid #d3dff5;background:#f1f6ff}
        aside{position:fixed;bottom:16px;left:16px;z-index:900;background:white;text-align:left;box-sizing:border-box;width:min(400px,calc(100vw - 32px));padding:17px;border-radius:16px;border:1px solid #dce4ef;box-shadow:0 8px 34px #10284622}
        a{color:#1649bc} p{margin:6px 0 14px} nav{display:flex;gap:10px} nav button{flex:1}
        #settings{font-size:13px;margin:8px 0;background:white}
        @media print{ :host{display:none} }
    </style>
    <button id="settings">Analytics preferences</button>
    <aside aria-label="Analytics preferences" hidden>
        <strong>Allow analytics cookies?</strong>
        <p>Google Analytics helps us measure visits, video and demo clicks, downloads, WhatsApp enquiries, signups and confirmed subscriptions. We do not send your payment details. You can change this choice below. <a href="/privacy">Privacy policy</a></p>
        <nav><button id="decline">Decline</button><button id="allow">Allow</button></nav>
    </aside>`
    document.body.append(host)
    const panel = ui.querySelector('aside')
    let frame, ready = false, queue = []
    const path = location.pathname === '/syncora' ? '/' : location.pathname
    let referrer = ''
    try { referrer = new URL(document.referrer).origin } catch {}
    function send(event) {
        if (!frame || choice !== 'yes') return
        if (!ready) { queue.push(event); return }
        frame.contentWindow.postMessage({event,path,referrer}, location.origin)
    }
    function start() {
        if (frame) return
        frame = document.createElement('iframe')
        frame.hidden = true
        frame.referrerPolicy = 'no-referrer'
        frame.src = '/learn/measure.html'
        frame.onload = () => {
            ready = true
            queue.splice(0).forEach(send)
        }
        document.body.append(frame)
        send('page_view')
        if (path === '/live-demo') send('demo_open')
    }
    function update(value) {
        choice = value
        panel.hidden = value === 'yes' || value === 'no'
        if (value === 'yes') { start(); return }
        frame?.remove()
        frame = null
        ready = false
        queue = []
        for (const cookie of document.cookie.split(';')) {
            const name = cookie.split('=')[0].trim()
            if (/^_ga(?:_|$)/.test(name)) document.cookie = name + '=; Max-Age=0; Path=/; Domain=tallyonmob.com'
        }
    }
    ui.querySelector('#settings').onclick = () => { panel.hidden = false; ui.querySelector('#decline').focus() }
    for (const [selector,value] of [['#decline','no'],['#allow','yes']]) {
        ui.querySelector(selector).onclick = () => {
            try { localStorage.setItem(key,value) } catch { panel.hidden = true; return }
            update(value)
        }
    }
    window.addEventListener('storage', e => { if (e.key === key || e.key === null) update(e.newValue) })
    window.addEventListener('syncora:public-action', e => {
        if (['trial_cta_click','whatsapp_inquiry_click','connector_download_click','embedded_demo_open','video_demo_click'].includes(e.detail?.name)) send(e.detail.name)
    })
    update(choice)
})()
