import { publicExtras, guideExtras } from './public-extras.mjs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { build, createServer } from 'vite';
import react from '@vitejs/plugin-react';
import {videoSchema} from '../src/config/productDemo.mjs';
import { buildPageSchema, getSearchPage, searchPages, siteOrigin, socialImage } from '../src/config/searchPages.mjs';

import { digest, loadApprovedArticles, renderResourcePages } from './seo-content.mjs';

const dist = resolve(process.env.SYNCORA_PREVIEW_BUILD === '1' ? '.local-preview/next' : 'dist');
const manifestPath = resolve(dist, 'seo-client-manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const template = await readFile(resolve(dist, 'index.html'), 'utf8');
const escape = value => String(value).replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const meta = (attribute, key, value) => `<meta ${attribute}="${key}" content="${escape(value)}" />`;
const robots = meta('name', 'robots', 'noindex, follow');

// Keep the SPA/API routes working while serving a separate HTML response for public URLs.
const base = template
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\b[^>]*(?:name="(?:description|robots|twitter:[^"]+)"|property="og:[^"]+")[^>]*>/gi, '')
    .replace(/<link\b[^>]*rel="canonical"[^>]*>/gi, '')
    .replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<noscript>[\s\S]*?<\/noscript>/i, '');
if (!base.includes('<div id="root"></div>')) throw new Error('App root missing from built HTML');

const staticGuideBase = base
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*(?:rel="(?:modulepreload|manifest)"|href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*")[^>]*>/gi, '');

// Keep the public homepage interactive without loading the signed-in application's dependencies.
// This second entry reuses the landing component and its existing stylesheet from the manifest.
// Bundle the QR encoder only for the opt-in browser tool. No user values cross the network.
await build({
    configFile: false, publicDir: false, logLevel: 'warn',
    build: {
        outDir: resolve(dist, 'learn'), emptyOutDir: false,
        lib: {entry: resolve('scripts/public-qr.mjs'), formats: ['es'], fileName: () => 'qr.js'},
        minify: 'esbuild',
    },
});
// Hydrate only the contact form. Its existing dynamic database import stays
// behind Submit so visitors never have to boot the entire dashboard.
const contactBuild = await build({
    configFile:false, publicDir:false, plugins:[react()],logLevel:'warn',
    resolve:{alias:{'@':resolve('src')}},
    build:{outDir:dist,emptyOutDir:false,rollupOptions:{input:resolve('scripts/contact-client.tsx'),
        output:{entryFileNames:'assets/contact-[hash].js',chunkFileNames:'assets/contact-[name]-[hash].js'}}},
});
const contact = contactBuild.output.find(file => file.type === 'chunk' && file.isEntry);
const contactBase = staticGuideBase.replace('</head>', `<script type="module" src="/${contact.fileName}"></script></head>`);
const landingBuild = await build({
    configFile: false, plugins: [react()], publicDir: false, logLevel:'warn',
    build: {
        write: false,
        rollupOptions: {input: resolve('scripts/landing-client.tsx'), output: {inlineDynamicImports:true}},
    },
});
const landing = landingBuild.output.find(file => file.type === 'chunk' && file.isEntry);
const appEntry = base.match(/<script type="module"[^>]*src="(\/assets\/[^"]+\.js)"><\/script>/)?.[1];
if (!landing || !appEntry) throw new Error('Missing public or app entry');
await writeFile(resolve(dist, landing.fileName), landing.code);

// Workbox can serve index.html for an app deep link. Always boot the normal app on
// those paths, on auth callbacks, and for existing sessions (including sign-in redirects).
const externalFonts = /<link\b[^>]*href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>/gi;
// Dashboard styles and web fonts are only needed for app sessions and callbacks.
const appStyles = /<link\b[^>]*rel="stylesheet"[^>]*href="\/assets\/index-[^"]+\.css"[^>]*>/gi;
const deferred = [...(base.match(externalFonts) ?? []), ...(base.match(appStyles) ?? [])].join('');
const landingBase = base
    .replace(externalFonts, '')
    .replace(appStyles, '')
    .replace(/<link[^>]*href="\/favicon\.ico"[^>]*>/g, '')
    .replace('</head>', '<template id="app-styles">'+deferred+'</template></head>')
    .replace(/<link\b[^>]*rel="modulepreload"[^>]*>/gi, '')
    .replace(/<script type="module"[^>]*src="[^"]+"><\/script>/, () => `<script type="module">
        let showLanding = false;
        try {
            const publicPath = ['/', '/syncora', '/syncora/'].includes(location.pathname);
            const callback = /[?&#](code|token_hash|error|access_token|refresh_token|companyId|type)=/.test(location.search+location.hash);
            const session = Object.keys(localStorage).some(key => key.startsWith('sb-') && key.endsWith('-auth-token'));
            const native = window.Capacitor?.isNativePlatform?.();
            showLanding = publicPath && !callback && !native && !session;
        } catch {}
        const app = () => {
            const template = document.querySelector('#app-styles');
            if (template) document.head.append(template.content.cloneNode(true));
            return import("${appEntry}");
        };
        if (showLanding) import("/${landing.fileName}").catch(app);
        else app();
    </script>`);

// Anonymous pricing requests need only the HTML. Keep all plan selection,
 // callback and authenticated traffic on the existing application path.
const ratesBase = staticGuideBase.replace('</head>', `<link rel="stylesheet" href="/learn/rates.css">
<script type="module">
    let app = !!location.search || !!location.hash || !!window.Capacitor?.isNativePlatform?.();
    try {app ||= Object.keys(localStorage).some(key=>key.startsWith('sb-') && key.endsWith('-auth-token'))} catch {app=true}
    if(app) import("${appEntry}");
</script></head>`);
const server = await createServer({
    configFile: false,
    mode: 'production',
    plugins: [react()],
    resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: 'custom',
});
try {
    const { renderSearchPage } = await server.ssrLoadModule('/scripts/searchRender.tsx');
    const outputs = [];
    for (const path of [...Object.keys(searchPages), '/syncora']) {
        const { title, description, canonical } = getSearchPage(path);
        const { file, markup: rendered } = renderSearchPage(path);
        const markup = rendered.replace('<a href="/live-demo">Open the sample company</a>', original => guideExtras(path) || original);
        const styles = new Set();
        const visited = new Set();
        const addStyles = id => {
            if (visited.has(id)) return;
            visited.add(id);
            const chunk = manifest[id];
            if (!chunk) throw new Error(`Missing client manifest entry: ${id}`);
            chunk.css?.forEach(style => styles.add(style));
            chunk.imports?.forEach(addStyles);
        };
        addStyles(file);
        const hindi = path === '/guides/tally-mobile-hindi';
        const head = [
            `<title>${escape(title)}</title>`,
            meta('name', 'description', description),
            meta('name', 'robots', 'index, follow, max-image-preview:large'),
            `<link rel="canonical" href="${escape(canonical)}" />`,
            meta('property', 'og:type', 'website'),
            meta('property', 'og:site_name', 'Syncora'),
            meta('property', 'og:locale', hindi ? 'hi_IN' : 'en_IN'),
            meta('property', 'og:title', title),
            meta('property', 'og:description', description),
            meta('property', 'og:url', canonical),
            meta('property', 'og:image', socialImage),
            meta('property', 'og:image:width', '1200'),
            meta('property', 'og:image:height', '630'),
            meta('property', 'og:image:alt', 'Syncora — Tally on mobile and web'),
            meta('name', 'twitter:card', 'summary_large_image'),
            meta('name', 'twitter:title', title),
            meta('name', 'twitter:description', description),
            meta('name', 'twitter:image', socialImage),
            ...[...styles].filter(style => !base.includes(`href="/${style}"`))
                .map(style => `<link rel="stylesheet" href="/${escape(style)}" />`),
        ];
        const schema = buildPageSchema(canonical === siteOrigin + '/' ? '/' : path);
        if (path === '/') schema['@graph'].push(videoSchema());
        const schemaJson = JSON.stringify(schema).replaceAll('<', '\\u003c');
        head.push(`<script id="public-search-schema" type="application/ld+json">${schemaJson}</script>`);
        const pageBase = path === '/contact' ? contactBase : path === '/pricing' ? ratesBase : (file.endsWith('/SyncoraGuidePage.tsx') || ['/privacy','/about'].includes(path)) ? staticGuideBase
            : file.endsWith('/SyncoraLandingPage.tsx') ? landingBase : base.replace(externalFonts, '');
        const html = pageBase.replace(/<html lang="[^"]+"/, hindi ? '<html lang="hi-IN"' : '<html lang="en-IN"').replace('</head>', () => `${head.join('\n')}\n</head>`)
            .replace('<div id="root"></div>', () => `<div id="root">${markup}</div>`);
        const output = resolve(dist, path === '/' ? 'index.html' : `search-pages${path}.html`);
        outputs.push([output, html]);
    }
    const resources = [...renderResourcePages(await loadApprovedArticles()), ...publicExtras()];
    for (const { path, html } of resources) outputs.push([resolve(dist, 'search-pages' + path + '.html'), html]);
    const publicPaths = [...Object.keys(searchPages), ...resources.map(page => page.path)];
    const measurement = (await readFile(resolve('scripts/measure.js'), 'utf8'))
        .replace('__PUBLIC_PATHS__', JSON.stringify(publicPaths));
    await writeFile(resolve(dist, 'learn/measure.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Syncora analytics</title></head><body><script>'+measurement+'</script></body></html>');
    const consent = await readFile(resolve('scripts/consent.js'), 'utf8');
    const events = await readFile(resolve('scripts/public-events.js'), 'utf8');
    for (const [output, html] of outputs) {
        await mkdir(dirname(output), { recursive: true });
        const tracked = html.replace('</body>', () => '<script>'+events+'</script><script>'+consent+'</script></body>');
        await writeFile(output, tracked);
    }
    await writeFile(resolve(dist, 'app-shell.html'), base.replace('</head>', `<title>Syncora</title>${robots}</head>`));

    // A build is not a content edit. Omit optional lastmod until per-page revision dates are available.
    if (new Set(publicPaths).size !== publicPaths.length) throw new Error('Duplicate canonical page');
    const locations = publicPaths.map(path => `  <url><loc>${escape(new URL(path, siteOrigin).href)}</loc></url>`);
    await writeFile(resolve(dist, 'sitemap.xml'), [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...locations, '</urlset>', '',
    ].join('\n'));
    await writeFile(resolve(dist, 'seo-content-revision.txt'), digest(JSON.stringify(resources)) + '\n');
    await rm(manifestPath);
    console.log(`Rendered ${publicPaths.length} indexable Syncora pages.`);
} finally {
    await server.close();
}
