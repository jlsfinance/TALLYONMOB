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
        button{cursor:pointer;font:inherit;font-weight:600;padding:8px 12px;border-radius:11px;color:#1749b9;border:1px solid #d3dff5;background:#f1f6ff}
        aside{position:fixed;bottom:10px;left:10px;z-index:900;background:white;text-align:left;box-sizing:border-box;width:min(345px,calc(100vw - 20px));padding:12px;border-radius:16px;border:1px solid #dce4ef;box-shadow:0 8px 34px #10284622}
        a{color:#1649bc} p{margin:3px 0 8px;font-size:12px} nav{display:flex;gap:10px} nav button{flex:1}
        #settings{font-size:13px;margin:8px 0;background:white}
        @media print{ :host{display:none} }
    </style>
    <button id="settings">Analytics preferences</button>
    <aside aria-label="Analytics preferences" hidden>
        <strong>Allow analytics cookies?</strong>
        <p>Measure visits, page performance, demo use and signups with Google Analytics. <a href="/privacy">Privacy policy</a></p>
        <nav><button id="decline">Decline</button><button id="allow">Allow</button></nav>
    </aside>`
    document.body.append(host)
    const panel = ui.querySelector('aside')
    let frame, ready = false, queue = []
    const path = location.pathname === '/syncora' ? '/' : location.pathname
    let referrer = ''
    try { referrer = new URL(document.referrer).origin } catch {}
    const initialPath = location.pathname
    let started = false, invalidated = false
    function observePerformance() {
        if (started || invalidated || !window.PerformanceObserver) return
        started = true
        const report = ({name, value, rating}) => {
            if (invalidated || choice !== 'yes' || location.pathname !== initialPath) return
            send('web_vital', { name, value, rating })
        }
        import('__VITALS_URL__').then(({onCLS, onINP, onLCP}) => {
            if (choice !== 'yes' || invalidated) return
            for (const observe of [onCLS, onINP, onLCP]) observe(report)
        }).catch(() => {})
    }
    // A document that navigated into the app must not resume public measurements.
    window.navigation?.addEventListener('navigate', e => {
        if (e.destination.sameDocument && new URL(e.destination.url).pathname !== initialPath) invalidated = true
    })
    function send(event, metric) {
        if (!frame || choice !== 'yes') return
        if (!ready) { queue.push([event, metric]); return }
        frame.contentWindow.postMessage({event,path,referrer,metric}, location.origin)
    }
    function start() {
        if (frame) return
        frame = document.createElement('iframe')
        frame.hidden = true
        frame.referrerPolicy = 'no-referrer'
        frame.src = '/learn/measure.html'
        frame.onload = () => {
            ready = true
            queue.splice(0).forEach(args => send(...args))
        }
        document.body.append(frame)
        send('page_view')
        observePerformance()
        if (path === '/live-demo') send('demo_open')
    }
    function update(value) {
        choice = value
        panel.hidden = value === 'yes' || value === 'no'
        if (value === 'yes') { start(); return }
        if (started) invalidated = true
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
        if (['trial_cta_click','connector_download_click','embedded_demo_open'].includes(e.detail?.name)) send(e.detail.name)
    })
    update(choice)
})()
