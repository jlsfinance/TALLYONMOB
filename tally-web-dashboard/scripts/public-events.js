// Publish intent to an existing first-party listener. No analytics SDK, cookies or network calls.
(() => {
    const emit = name => {
        window.dispatchEvent(new CustomEvent('syncora:public-action', { detail: { name } }))
        if (Array.isArray(window.dataLayer)) window.dataLayer.push({event:name})
    }
    if (location.pathname === '/live-demo' && window.top === window.self) emit('demo_open')
    document.addEventListener('click', event => {
        const link = event.target.closest('a[href]')
        if (!link) return
        const url = new URL(link.href)
        if (url.origin !== location.origin) return
        if (url.pathname === '/api/connector-download') emit('connector_download_click')
        if (url.pathname === '/login' && /trial|free|मुफ्त/i.test(link.textContent)) emit('trial_cta_click')
    })
    document.addEventListener('toggle', event => {
        if (event.target.open && event.target.querySelector('iframe[src^="/live-demo"]')) emit('embedded_demo_open')
    }, true)
})()
