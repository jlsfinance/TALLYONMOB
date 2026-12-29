import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'url'
import path from 'path'
import tallySyncHandler from './api/tally/sync.js'
import routing from './vercel.json'
import { siteOrigin } from './src/config/searchPages.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '')
    const interactiveLogin = env.VITE_INTERACTIVE_LOGIN === 'true' ||
        (env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'codex/interactive-login-preview')
    const rawJlsApiBaseUrl = String(env.JLS_API_BASE_URL || env.VITE_JLS_API_BASE_URL || '').trim()
    const rawSupabaseUrl = String(env.VITE_SUPABASE_URL || '').trim()
    const server = {
        port: 3000,
        proxy: {
            '/api/v1/subscriptions': { target: 'http://127.0.0.1:5000', changeOrigin: true },
            '^/api/whatsapp-otp$': {
                target: 'https://tallyonmob.com', changeOrigin: true, secure: true,
                configure(proxy) {
                    proxy.on('proxyReq', req => {
                        req.removeHeader('cookie')
                        req.removeHeader('authorization')
                    })
                }
            },
        },
        watch: {
            ignored: ['**/android/**', '**/ios/**', '**/node_modules/**'],
        },
    }

    if (rawJlsApiBaseUrl) {
        server.proxy['/api/handoff'] = {
            target: rawJlsApiBaseUrl.replace(/\/$/, ''),
            changeOrigin: true,
            secure: true,
        }
    }

    // Supabase handles CORS natively, no dev proxy needed for its APIs.
    // If you still need to proxy specific backend endpoints, add them here.

    return {
        base: '/',
        define: {
            'import.meta.env.VITE_INTERACTIVE_LOGIN': JSON.stringify(String(interactiveLogin))
        },
        optimizeDeps: {
            include: ['qrcode', 'react-window'],
        },
        plugins: [
            tallyApiDevPlugin(),
            react(),
            {
                name: 'syncora-public-origin',
                transformIndexHtml: html => {
                    const page = html.replaceAll('__SYNCORA_SITE_ORIGIN__', siteOrigin)
                    if (!interactiveLogin) return page
                    return page.replace('</head>', `<style>
                        html.il-boot,html.il-boot body,html.il-boot #root {
                            background:linear-gradient(152deg,#1b2565,#131a4a,#0a3d4a) fixed!important
                        }
                    </style><script>
                        if (['/login', '/auth/login'].includes(location.pathname))
                            document.documentElement.classList.add('il-boot')
                    </script></head>`)
                },
            },
            VitePWA({
                registerType: 'autoUpdate',
                injectRegister: null,
                includeAssets: ['app_icon.svg', 'favicon.ico'],
                manifest: false,
                workbox: {
                    globIgnores: ['learn/**'],
                    globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,woff,ttf}'],
                    importScripts: ['/reminder-push-worker.js'],
                    runtimeCaching: [
                        {
                            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                            handler: 'CacheFirst',
                            options: {
                                cacheName: 'google-fonts-cache',
                                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }
                            }
                        },
                        {
                            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                            handler: 'CacheFirst',
                            options: {
                                cacheName: 'gstatic-fonts-cache',
                                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }
                            }
                        },
                        {
                            urlPattern: /^https:\/\/pfqmqpboomwtxgyfqnsn\.supabase\.co\/rest\/.*/i,
                            handler: 'NetworkFirst',
                            options: {
                                cacheName: 'supabase-api-cache',
                                expiration: { maxEntries: 50, maxAgeSeconds: 5 * 60 },
                                networkTimeoutSeconds: 3,
                                cacheableResponse: { statuses: [0, 200] }
                            }
                        },
                        {
                            urlPattern: /^https:\/\/pfqmqpboomwtxgyfqnsn\.supabase\.co\/auth\/.*/i,
                            handler: 'NetworkOnly'
                        },
                        {
                            urlPattern: /^https:\/\/api\.qrserver\.com\/.*/i,
                            handler: 'CacheFirst',
                            options: {
                                cacheName: 'qr-code-cache',
                                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 }
                            }
                        },
                        {
                            urlPattern: /\.(?:png|gif|jpg|jpeg|webp|svg)$/i,
                            handler: 'CacheFirst',
                            options: {
                                cacheName: 'images-cache',
                                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 }
                            }
                        }
                    ],
                    navigateFallback: 'index.html',
                    // Match only the same app URLs as Vercel, so the worker cannot mask a 404.
                    navigateFallbackAllowlist: [
                        /^\/(?:\?|$)/,
                        ...routing.rewrites.filter(rule => rule.destination === '/app-shell.html')
                            .map(({ source }) => new RegExp('^' + source.replaceAll('[^/]', '[^/?]') + '/?(?:\\?|$)', 'i')),
                    ],
                    // Never substitute a precached landing page for an online sign-in.
                    navigateFallbackDenylist: [/^\/auth\//, /^\/login\/?(?:\?|$)/],
                },
                devOptions: { enabled: false }
            }),
        ],
        server,
        resolve: {
            alias: {
                '@': path.resolve(__dirname, './src'),
            },
        },
        build: {
            chunkSizeWarningLimit: 800,
            rollupOptions: {
                output: {
                    manualChunks: {
                        'vendor-react': ['react', 'react-dom', 'react-router-dom'],
                        'vendor-supabase': ['@supabase/supabase-js'],
                        'vendor-charts': ['recharts'],
                        'vendor-motion': ['framer-motion'],
                        'vendor-ui': ['lucide-react', 'react-hot-toast'],
                        'vendor-utils': ['date-fns', '@tanstack/react-query'],
                    },
                },
            },
        },
    }
})

function tallyApiDevPlugin() {
    return {
        name: 'tally-api-dev',
        configureServer(devServer) {
            devServer.middlewares.use(async (req, res, next) => {
                if (!req.url?.startsWith('/api/tally/sync')) {
                    next()
                    return
                }

                try {
                    const requestUrl = new URL(req.url, 'http://localhost')
                    const body = req.method === 'POST' ? await readJsonBody(req) : undefined
                    const adaptedReq = {
                        ...req,
                        method: req.method,
                        query: Object.fromEntries(requestUrl.searchParams.entries()),
                        body,
                    }
                    const adaptedRes = createJsonResponseAdapter(res)
                    await tallySyncHandler(adaptedReq, adaptedRes)
                } catch (error) {
                    res.statusCode = 500
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify({
                        ok: false,
                        status: 'offline',
                        error: error?.message || 'Local Tally API failed',
                    }))
                }
            })
        },
    }
}

function createJsonResponseAdapter(res) {
    let statusCode = 200
    return {
        setHeader: (name, value) => res.setHeader(name, value),
        status(code) {
            statusCode = code
            return this
        },
        json(payload) {
            res.statusCode = statusCode
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(payload))
        },
    }
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let raw = ''
        req.setEncoding('utf8')
        req.on('data', (chunk) => {
            raw += chunk
        })
        req.on('end', () => {
            if (!raw.trim()) {
                resolve({})
                return
            }
            try {
                resolve(JSON.parse(raw))
            } catch (error) {
                reject(error)
            }
        })
        req.on('error', reject)
    })
}
