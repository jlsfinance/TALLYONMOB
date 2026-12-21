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
    let resumePending = false;
    function resume() {
        if (!active || document.hidden) return;
        // A request started before suspension can still return an old pending result.
        if (current) resumePending = true;
        else wake();
    }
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
        document.removeEventListener('visibilitychange',resume);
        for (const name of ['focus','pageshow','online']) window.removeEventListener(name,resume);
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
            onProgress(requested || manual ? 'pending' : 'waiting');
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
        if (active) {
            const immediate = resumePending && !failures;
            resumePending = false;
            timer=window.setTimeout(wake,immediate ? 0 : 2000);
        }
    }
    onProgress('waiting');
    document.addEventListener('visibilitychange',resume);
    for (const name of ['focus','pageshow','online']) window.addEventListener(name,resume);
    timer=window.setTimeout(wake,750);
    return { stop, check() {
        if (!active) return;
        manual=true;
        onProgress('checking');
        wake();
    }};
}

export const progressText = {
    waiting: 'Send the prepared message in WhatsApp, then return here. We’ll sign you in automatically.',
    checking: 'Checking for confirmation…',
    pending: 'Still waiting. Send the WhatsApp message exactly as shown.',
    offline: 'You are offline. We will check again when you reconnect.',
};
