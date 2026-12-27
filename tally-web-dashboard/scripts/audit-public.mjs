// Run after build:web, optionally passing a public deployment URL for HTTP checks.
import {readFile} from 'node:fs/promises';
import {searchPages, siteOrigin, pageFaqs, homepageFaqs, pricingLine, supportEmail} from '../src/config/searchPages.mjs';
import {guideDirectory} from '../src/config/guideDirectory.mjs';
const host = process.argv[2] && new URL(process.argv[2]);
const {rewrites} = JSON.parse(await readFile('vercel.json','utf8'));
const appRoutes = rewrites.filter(r=>r.destination==='/app-shell.html').map(r=>new RegExp('^'+r.source+'$'));
const check = (ok, message) => { if (!ok) { console.error(message); process.exitCode = 1; } };
async function read(path, expected = 200) {
  if (!host) {
    if (expected === 404) {
      check(!appRoutes.some(route=>route.test(path)), 'Unexpected app shell fallback '+path);
      return readFile('dist/404.html','utf8');
    }
    const file = path === '/' ? '/index.html' : ['/robots.txt','/llms.txt','/sitemap.xml'].includes(path)
        ? path : '/search-pages'+path+'.html';
    return readFile('dist'+file,'utf8');
  }
  const res = await fetch(new URL(path, host), {redirect:'manual'});
  console.log(path, res.status);
  check(res.status === expected, 'Unexpected HTTP status ' + path);
  return res.text();
}
const robots = await read('/robots.txt');
check(robots.includes('Sitemap: '+siteOrigin+'/sitemap.xml') &&
  robots.match(/^Disallow:.+$/gm)?.every(s => s.trim() === 'Disallow: /api/'), 'robots policy');
const facts = await read('/llms.txt');
check(facts.includes(pricingLine) && facts.includes(supportEmail),'LLM facts');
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
const titles = new Set();
const descriptions = new Set();
check(new Set(paths).size===paths.length, 'Duplicate sitemap URLs');
const app = await readFile('src/App.tsx','utf8');
for (const [,route] of app.matchAll(/path="(\/[^"]+)"/g)) {
  if (paths.includes(route) || ['/syncora','/*'].includes(route)) continue;
  const sample = route.replace('/legal/:slug','/legal/privacy-policy').replace(/:\w+/g,'example');
  check(appRoutes.some(r=>r.test(sample)), 'App route missing '+route);
}

const decode = s => s.replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&#x27;',"'").replaceAll('&quot;','"');
for (const p of [...Object.keys(searchPages),'/guides','/resources','/features']) check(paths.includes(p),'Missing sitemap URL '+p);
for (const p of new Set(paths)) {
  const html = await read(p);
  const body = decode(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
  for (const [,email] of body.matchAll(/href="mailto:([^"?]+)/gi))
    check(email===supportEmail,'Support address '+p);
  const outgoing = links(body);
  const pageTitle = body.match(/<title>([^<]+)<\/title>/i)?.[1];
  const description = body.match(/name="description" content="([^"]+)"/i)?.[1];
  check(pageTitle && !titles.has(pageTitle),'Missing or repeated title '+p);
  check(description && !descriptions.has(description),'Missing or repeated description '+p);
  titles.add(pageTitle);
  descriptions.add(description);
  check(!/name="robots" content="[^"]*noindex/i.test(body),'Noindex in sitemap '+p);
  check(body.match(/<h1\b/gi)?.length===1,'Heading count '+p);
  if (p==='/guides') for (const path of paths.filter(url=>url.startsWith('/guides/')))
    check(outgoing.includes(path),'Missing guide link '+path);
  for (const href of outgoing) {
    check(paths.includes(href) || href==='/api/connector-download' || appRoutes.some(route=>route.test(href)), 'Unresolved link '+p+' to '+href);
  }
  graph.set(p,outgoing);
  const canonical = body.match(/<link[^>]+rel="canonical"[^>]*>/gi) || [];
  check(canonical.length === 1 && canonical[0].includes('href="'+siteOrigin+p+'"'), 'Canonical '+p);
  if (searchPages[p]) {
    const [title, description] = searchPages[p];
    check(body.includes('<title>'+title+'</title>') && body.includes('name="description" content="'+description+'"'), 'Metadata '+p);
  }
  if (['/','/pricing','/features','/resources'].includes(p))
    for (const target of links(guideDirectory)) check(outgoing.includes(target),p+' missing '+target);
  if (p==='/guides') {
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const listed = schema['@graph'].find(n=>n['@type']==='CollectionPage').mainEntity.itemListElement;
    const guides = paths.filter(path=>path.startsWith('/guides/'));
    check(listed.length===guides.length && guides.every(path=>listed.some(item=>item.url===siteOrigin+path)),'Guide directory schema');
  }
  const words = s => s.trim().split(/\s+/).length;
  const concise = s => words(s)>=40 && words(s)<=60;
  const expectedFaq = p==='/' ? homepageFaqs : pageFaqs[p];
  for (const {question,answer} of expectedFaq || []) {
    check(body.includes(question) && body.includes(answer) && (p==='/' ? words(answer)>0 && words(answer)<=60 : concise(answer)),'FAQ copy '+p+' '+question);
  }
  if (p==='/') check(!/100\+?\s+reviews/i.test(body),'Unsupported review count');
  if (p==='/pricing') {
    check(pageTitle==='Tally Mobile App Price | ₹159/month or ₹999/year | Syncora','Pricing title');
    check(description==='Compare Syncora plans for Tally on mobile. Try 90 days free without a card, then pay ₹159/month, ₹599 for 6 months or ₹999/year plus 18% GST per account.','Pricing description');
    check(body.includes(pricingLine) && body.includes(supportEmail),'Pricing facts');
  }
  if (p==='/guides/tally-voucher-entry-on-mobile')
    check(pageTitle==='Tally Voucher Entry on Mobile | Sales & Receipts | Syncora' && body.includes('<h1>Tally voucher entry on mobile</h1>'),'Voucher metadata');
  if (p==='/guides/tally-on-mobile-reddit')
    check(pageTitle==='Tally on Mobile — What Reddit Users Ask, Answered | Syncora' && body.includes('<h1>Tally on mobile: the questions Reddit asks, answered honestly</h1>'),'Reddit metadata');
  if (!p.startsWith('/guides/')) continue;
  const intro = body.match(/<\/h1>\s*<p[^>]*>([^<]+)/)?.[1] || '';
  check(concise(intro), 'Intro '+p+' '+words(intro));
  check(body.includes(pricingLine) && body.includes('Start the 90-day free trial'),'Guide facts '+p);
  const siblings = new Set(outgoing.filter(u=>u.startsWith('/guides/') && u!==p));
  check([2,3].includes(siblings.size),'Sibling count '+p+' '+siblings.size);
  check(!/>\s*click here\s*<\/a>/i.test(body),'Anchor text '+p);
  for (const target of ['/','/features','/pricing','/guides']) check(outgoing.includes(target),p+' missing '+target);
  const nodes = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(m => JSON.parse(m[1])['@graph'] || []);
  check(nodes.some(n=>n['@type']==='TechArticle' && n.url===siteOrigin+p),'Article '+p);
  const crumbs = nodes.find(n => n['@type']==='BreadcrumbList')?.itemListElement;
  check(crumbs?.length===3 && crumbs.every((n,i)=>n.position===i+1 && n.item===siteOrigin+['/','/guides',p][i]),'Breadcrumbs '+p);
  const faq = nodes.find(n=>n['@type']==='FAQPage')?.mainEntity;
  check(faq?.length===pageFaqs[p]?.length && faq?.every(n=>n['@type']==='Question' &&
    n.acceptedAnswer['@type']==='Answer' && body.includes(n.name) && body.includes(n.acceptedAnswer.text)), 'FAQ '+p);
}
const reddit = '/guides/tally-on-mobile-reddit';
check([2,3].includes(paths.filter(p=>p.startsWith('/guides/') && p!==reddit && graph.get(p).includes(reddit)).length),'Reddit incoming links');
let seen = new Set(['/']);
for(let i=0;i<3;i++) seen = new Set([...seen,...[...seen].flatMap(p=>graph.get(p)||[])]);
for(const path of paths) check(seen.has(path),'Beyond three clicks '+path);

console.log('Checked',paths.length,'sitemap URLs and',paths.filter(p=>p.startsWith('/guides/')).length,'guides.');
