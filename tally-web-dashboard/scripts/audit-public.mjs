// node scripts/audit-public.mjs https://preview.example
import {searchPages, siteOrigin, pageFaqs} from '../src/config/searchPages.mjs';
import {guideDirectory} from '../src/config/guideDirectory.mjs';
const host = new URL(process.argv[2]);
const check = (ok, message) => { if (!ok) { console.error(message); process.exitCode = 1; } };
async function read(path, expected = 200) {
  const res = await fetch(new URL(path, host), {redirect:'manual'});
  console.log(path, res.status);
  check(res.status === expected, 'Unexpected HTTP status ' + path);
  return res.text();
}
const robots = await read('/robots.txt');
check(robots.includes('Sitemap: '+siteOrigin+'/sitemap.xml') &&
  robots.match(/^Disallow:.+$/gm)?.every(s => s.trim() === 'Disallow: /api/'), 'robots policy');
await read('/llms.txt');
const missing = await read('/guides/definitely-missing-check', 404);
for (const p of ['/','/pricing','/features','/guides']) check(missing.includes('href="'+p+'"'), 'Missing 404 link '+p);
await read('/this-path-does-not-exist-8439', 404);
const xml = await read('/sitemap.xml');
const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => {
  const url = new URL(m[1]);
  check(url.origin === siteOrigin, m[1]);
  return url.pathname;
});
const links = html => [...html.matchAll(/<a\b[^>]*?\bhref=["']([^"']+)["']/gi)]
  .flatMap(m => { try { const url = new URL(m[1], siteOrigin); return url.origin === siteOrigin ? [url.pathname] : []; } catch { return []; } });
const graph = new Map();
const decode = s => s.replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&#x27;',"'").replaceAll('&quot;','"');
for (const p of [...Object.keys(searchPages),'/guides','/resources','/features']) check(paths.includes(p),'Missing sitemap URL '+p);
for (const p of new Set(paths)) {
  const html = await read(p);
  const body = decode(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
  const outgoing = links(body);
  graph.set(p,outgoing);
  const canonical = body.match(/<link[^>]+rel="canonical"[^>]*>/gi) || [];
  check(canonical.length === 1 && canonical[0].includes('href="'+siteOrigin+p+'"'), 'Canonical '+p);
  if (searchPages[p]) {
    const [title, description] = searchPages[p];
    check(body.includes('<title>'+title+'</title>') && body.includes('name="description" content="'+description+'"'), 'Metadata '+p);
  }
  if (['/','/features','/pricing','/resources'].includes(p))
    for (const target of links(guideDirectory)) check(outgoing.includes(target),p+' missing '+target);
  if (!p.startsWith('/guides/')) continue;
  check(body.match(/<h1\b/g)?.length === 1,'H1 '+p);
  for (const target of ['/','/features','/pricing','/guides']) check(outgoing.includes(target),p+' missing '+target);
  const nodes = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(m => JSON.parse(m[1])['@graph'] || []);
  const crumbs = nodes.find(n => n['@type']==='BreadcrumbList')?.itemListElement;
  check(crumbs?.length===3 && crumbs.every((n,i)=>n.position===i+1 && n.item===siteOrigin+['/','/guides',p][i]),'Breadcrumbs '+p);
  const faq = nodes.find(n=>n['@type']==='FAQPage')?.mainEntity;
  check(faq?.length===pageFaqs[p]?.length && faq?.every(n=>n['@type']==='Question' &&
    n.acceptedAnswer['@type']==='Answer' && body.includes(n.name) && body.includes(n.acceptedAnswer.text)), 'FAQ '+p);
}
let seen = new Set(['/']);
for(let i=0;i<3;i++) seen = new Set([...seen,...[...seen].flatMap(p=>graph.get(p)||[])]);
for(const path of paths) check(seen.has(path),'Beyond three clicks '+path);
