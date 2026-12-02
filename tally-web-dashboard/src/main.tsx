import React from 'react'
import ReactDOM from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import App from './App'
import AppErrorBoundary from './components/common/AppErrorBoundary'
import './index.css'
import './styles/AndroidExpressive.css'
import { initializeAndroidExperience } from './lib/androidExperience'

initializeAndroidExperience()

if ('serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
    window.addEventListener('load', () => {
        if (import.meta.env.DEV) {
            // Replace a production Workbox worker left on localhost with the
            // push-only worker. Its fetches must never serve stale dev modules.
            const staleController = navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js');
            if (!staleController) sessionStorage.removeItem('syncora-dev-worker-refresh');
            navigator.serviceWorker.register('/reminder-push-worker.js', { scope: '/' })
                .then(async registration => {
                    if (!staleController) return;
                    await registration.update();
                    const reload = () => {
                        if (!sessionStorage.getItem('syncora-dev-worker-refresh')) {
                            sessionStorage.setItem('syncora-dev-worker-refresh', '1');
                            window.location.reload();
                        }
                    };
                    navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
                    registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
                }).catch(error => console.warn('Could not update localhost service worker:', error));
        } else {
            navigator.serviceWorker.register('/sw.js').catch(() => {})
        }
    })
}

const logRuntimeIssue = (type: 'error' | 'rejection', payload: unknown) => {
    console.error(`[runtime:${type}]`, payload)
}

window.addEventListener('error', (event) => {
    logRuntimeIssue('error', event.error || event.message)
})

window.addEventListener('unhandledrejection', (event) => {
    logRuntimeIssue('rejection', event.reason)
    event.preventDefault()
})

let bootSplashDismissed = false
let nativeSplashHidden = false

export function dismissNativeSplash() {
    if (Capacitor.isNativePlatform() && !nativeSplashHidden) {
        nativeSplashHidden = true
        void import('@capacitor/splash-screen')
            .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 240 }))
            .catch(() => {})
    }

    if (bootSplashDismissed) return
    bootSplashDismissed = true

    const splashEl = document.getElementById('native-boot-splash')
    if (!splashEl) return
    splashEl.classList.add('is-hidden')
    window.setTimeout(() => {
        splashEl.remove()
    }, 280)
}

const isAndroidExperience = document.documentElement.dataset.platform === 'android'
if (Capacitor.isNativePlatform() || isAndroidExperience) {
    let appReady = false

    const finishSplashTransition = () => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                dismissNativeSplash()
            })
        })
    }

    window.addEventListener('syncora-app-ready', () => {
        if (appReady) return
        appReady = true
        finishSplashTransition()
    }, { once: true })

    // Reveal the WebView progress overlay smoothly once the shell has mounted.
    if (Capacitor.isNativePlatform()) {
        requestAnimationFrame(() => {
            if (!nativeSplashHidden) {
                nativeSplashHidden = true
                void import('@capacitor/splash-screen')
                    .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 240 }))
                    .catch(() => {})
            }
        })
    }

    // Safety ceiling so the splash can never stall on slow connections.
    window.setTimeout(() => {
        if (!appReady) {
            appReady = true
            finishSplashTransition()
        }
    }, 1400)
}

if (Capacitor.isNativePlatform()) {
    void (async () => {
        try {
            const { App: CapApp } = await import('@capacitor/app')

            if (Capacitor.getPlatform() !== 'android') {
                const { StatusBar, Style } = await import('@capacitor/status-bar')
                StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
                StatusBar.setBackgroundColor({ color: '#030712' }).catch(() => {})
            }

            CapApp.addListener('backButton', ({ canGoBack }) => {
                if (canGoBack) {
                    window.history.back()
                } else {
                    CapApp.exitApp()
                }
            })
        } catch (error) {
            logRuntimeIssue('error', error)
        }
    })()
}

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <AppErrorBoundary>
            <App />
        </AppErrorBoundary>
    </React.StrictMode>,
)
