// Served in a separate, no-referrer frame so automatic measurements
// cannot inspect form fields or follow the dashboard's history changes.
(() => {
    const id = 'G-B5VXQ00RV6'
    if (window === window.parent || location.origin !== 'https://tallyonmob.com' || !/^G-[A-Z0-9]+$/.test(id)) return
    const allowed = new Set(['web_vital','page_view','demo_open','embedded_demo_open','trial_cta_click','connector_download_click','sign_up'])
    const paths = new Set(__PUBLIC_PATHS__)
    let ready = false
    const gtag = function () { window.dataLayer.push(arguments) }
    window.addEventListener('message', e => {
        if (e.source !== window.parent || e.origin !== location.origin || !allowed.has(e.data?.event)) return
        const name = e.data.event
        const path = name === 'sign_up' ? '/login' : e.data.path
        if (name !== 'sign_up' && !paths.has(path)) return
        try { if (localStorage.getItem('syncora.analytics.v1') !== 'yes') return } catch { return }
        let vital
        if (name === 'web_vital') {
            const {name: metric, value, rating} = e.data.metric || {}
            if (!['LCP','INP','CLS'].includes(metric) || !Number.isFinite(value) || value < 0 ||
                !['good','needs-improvement','poor'].includes(rating)) return
            vital = {
                event: 'cwv_' + metric.toLowerCase() + '_' + rating.replace('-', '_'),
                value: Math.round(value * (metric === 'CLS' ? 1000 : 1))
            }
        }
        if (!ready) {
            ready = true
            window.dataLayer = []
            gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'})
            gtag('js', new Date())
            gtag('config',id,{
                send_page_view:false, allow_google_signals:false, allow_ad_personalization_signals:false,
                page_location:location.origin + path, page_title:'Syncora ' + path,
                page_referrer: /^(https?:\/\/)[a-z0-9.-]+$/i.test(e.data.referrer || '') ? e.data.referrer : ''
            })
            const tag = document.createElement('script')
            tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id
            tag.async = true
            tag.referrerPolicy = 'no-referrer'
            document.head.append(tag)
        }
        if (vital) return gtag('event',vital.event,{value:vital.value})
        gtag('event',name,name === 'sign_up' ? {method:'email'} : {})
    })
})()
