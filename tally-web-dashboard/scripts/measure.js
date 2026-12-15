// Served in a separate, no-referrer frame so automatic measurements
// cannot inspect form fields or follow the dashboard's history changes.
(() => {
    const id = 'G-B5VXQ00RV6'
    if (window === window.parent || location.origin !== 'https://tallyonmob.com' || !/^G-[A-Z0-9]+$/.test(id)) return
    const allowed = new Set(['page_view','demo_open','embedded_demo_open','trial_cta_click','whatsapp_inquiry_click','connector_download_click','sign_up','paid_subscription','video_demo_click'])
    const paths = new Set(__PUBLIC_PATHS__)
    let ready = false
    const gtag = window.gtag = function () { window.dataLayer.push(arguments) }
    window.addEventListener('message', e => {
        if (e.source !== window.parent || e.origin !== location.origin || !allowed.has(e.data?.event)) return
        const name = e.data.event
        const path = name === 'sign_up' ? '/login' : name === 'paid_subscription' ? '/pricing' : e.data.path
        if (name !== 'sign_up' && !paths.has(path)) return
        try { if (localStorage.getItem('syncora.analytics.v1') !== 'yes') return } catch { return }
        if (!ready) {
            ready = true
            // Keep automatic page metadata limited to a validated public path.
            history.replaceState(null, '', path)
            document.title = 'Syncora ' + path
            window.dataLayer = []
            gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
            gtag('js', new Date())
            gtag('config',id,{
                send_page_view:name === 'page_view', allow_google_signals:false, allow_ad_personalization_signals:false,
                page_location:location.origin + path, page_title:'Syncora ' + path,
                page_referrer: /^(https?:\/\/)[a-z0-9.-]+$/i.test(e.data.referrer || '') ? e.data.referrer : ''
            })
            const tag = document.createElement('script')
            tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id
            tag.async = true
            tag.referrerPolicy = 'no-referrer'
            document.head.append(tag)
        }
        // The initial config already sends the public page view.
        if (name === 'page_view') return
        gtag('event',name,{
            send_to:id, page_location:location.origin + path, page_title:'Syncora ' + path,
            ...(name === 'sign_up' ? {method:'email'} : {})
        })
    })
})()
