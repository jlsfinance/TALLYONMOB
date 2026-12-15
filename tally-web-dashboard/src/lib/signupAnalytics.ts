// The app never loads Google's script into a signed-in document.
export function trackVerifiedSignup() {
    try {
        if (location.origin !== 'https://tallyonmob.com' || window.top !== window ||
            localStorage.getItem('syncora.analytics.v1') !== 'yes') return;
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.referrerPolicy = 'no-referrer';
        frame.src = '/learn/measure.html';
        frame.onload = () => frame.contentWindow?.postMessage({event:'sign_up'}, location.origin);
        document.body.append(frame);
        setTimeout(() => frame.remove(), 15000);
    } catch { /* tracking must never block login */ }
}
