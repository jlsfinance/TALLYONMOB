// Recheck immediately when the user returns from the external WhatsApp app.
// A single outstanding request may consume a one-time verification, so wakeups
// must never race an already running request.
export function watchWhatsApp(
    expires: number,
    request: (signal: AbortSignal, manual: boolean) => Promise<any>,
    onTick: (remaining: number) => void,
    onResult: (data: any) => void,
    onError: (error: unknown) => void,
    onProgress: (state: 'waiting' | 'checking' | 'pending' | 'offline') => void,
) {
    let active = true;
    let timer: number;
    let current: AbortController | undefined;
    let failures = 0;
    let manual = false;
    const tick = () => {
        const remaining = Math.max(0,Math.ceil((expires-Date.now())/1000));
        onTick(remaining);
        if (!remaining) {
            stop();
            onResult({status:'expired'});
        }
    };
    const clock = window.setInterval(tick,1000);
    function stop() {
        active = false;
        clearInterval(clock);
        clearTimeout(timer);
        current?.abort();
        document.removeEventListener('visibilitychange',wake);
        for (const name of ['focus','pageshow','online']) window.removeEventListener(name,wake);
    }
    function wake() {
        if (active && !document.hidden) void poll();
    }
    async function poll() {
        if (!active || current) return;
        tick();
        if (!active) return;
        clearTimeout(timer);
        if (document.hidden) return;
        if (!navigator.onLine) {
            onProgress('offline');
            timer=window.setTimeout(wake,3000);
            return;
        }
        const controller = new AbortController();
        current = controller;
        const timeout = window.setTimeout(()=>controller.abort(),30000);
        try {
            const requested = manual;
            const data = await request(controller.signal, requested);
            if (requested) manual=false;
            if (!active) return;
            if (data.status !== 'pending') {
                stop();
                onResult(data);
                return;
            }
            failures=0;
            if (requested || manual) onProgress('pending');
        } catch (error) {
            if (!active) return;
            if ((controller.signal.aborted || error instanceof TypeError) && ++failures <= 2) {
                onProgress('offline');
            } else {
                stop();
                onError(error);
                return;
            }
        } finally {
            clearTimeout(timeout);
            current=undefined;
        }
        if (active) timer=window.setTimeout(wake,2000);
    }
    onProgress('waiting');
    document.addEventListener('visibilitychange',wake);
    for (const name of ['focus','pageshow','online']) window.addEventListener(name,wake);
    timer=window.setTimeout(wake,2000);
    return { stop, check() {
        if (!active) return;
        manual=true;
        onProgress('checking');
        wake();
    }};
}

export const progressText = {
    waiting: 'Message bhej kar isi screen par laut aaiye.',
    checking: 'WhatsApp se confirmation check kar rahe hain…',
    pending: 'Abhi confirmation nahi mila. Isi screen se khula hua message bina badle bhejein.',
    offline: 'Connection toot gaya. Internet aate hi phir check karenge.',
};
