import SyncoraCustomerVoices from './SyncoraCustomerVoices';
import WhatsAppDemo from './WhatsAppDemo';
import { guideDirectory } from '../config/guideDirectory.mjs';
import { useState } from 'react';
import { Link as RouterLink, type LinkProps } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Check, Download, LayoutGrid, MessageCircle, PlayCircle, Tags, ListChecks, ArrowLeftRight, BookOpen, Settings2, Library, Wrench, Languages, HelpCircle, Headphones, Menu, Monitor, Smartphone, X } from 'lucide-react';
import { APP_INFO } from '../config/appInfo';
import { homepageFaqs, supportEmail } from '../config/searchPages.mjs';
import SyncoraBrand from '../components/common/SyncoraBrand';
import SyncoraShowcase from './SyncoraShowcase';
import SyncoraWalkthrough from './SyncoraWalkthrough';
import './SyncoraLandingPage.css';

const screens = [
    ['ledger', 'Party ledger', 'Check a customer’s balance before calling about payment.', '/guides/tally-ledger-on-mobile'],
    ['invoice', 'Sales invoice', 'Open a bill and check its items, tax and total before sharing the PDF.', '/guides/tally-invoice-pdf-on-mobile'],
    ['stock', 'Stock on hand', 'Check available quantities before promising a delivery.', '/guides/tally-stock-on-mobile'],
    ['profit', 'Profit & loss', 'Review income and expenses for the selected period.', '/guides/tally-reports-on-mobile'],
] as const;

function ScreenTour() {
    const [index, choose] = useState(0);
    const [image,title,body,path] = screens[index];
    return <section id="features" className="sc-section landing-container tour">
        <div><small>Inside the web demo</small><h2>What do you need to check?</h2>
            <div className="tour-picker">{screens.map(([id,name],i)=>
                <button key={id} aria-current={index===i ? 'true' : undefined} onClick={()=>choose(i)}>{name}<ArrowRight size={16}/></button>)}</div>
            <p>{body}</p><a href={path}>Read the {title.toLowerCase()} guide →</a>
        </div>
        <div className="tour-preview"><a href={'/live-demo?view='+(image==='invoice'?'sales':image)}><img key={image} src={'/learn/'+image+'.png'} width="960" height="660" loading="lazy" alt={'Shaurya Traders demo showing '+title}/></a>
            <a href="/live-demo">Explore the demo company <ArrowUpRight size={16}/></a></div>
    </section>
}

// Standalone public HTML pages use real navigations so guides work without the app router.
function PublicLink({to, ...props}: LinkProps) {
    return <RouterLink reloadDocument to={to} {...props} />;
}

export default function SyncoraLandingPage({ standalone = false } = {}) {
    const Link = standalone ? PublicLink : RouterLink;
    const [menuOpen, setMenuOpen] = useState(false);
    return <div className="landing" id="top" onKeyDown={e=>{if(e.key==='Escape')setMenuOpen(false)}}>
        <a href="#overview" className="sc-skip">Skip to content</a>
        <header className="landing-header"><nav className="landing-nav" aria-label="Main navigation">
            <a href="#top" className="landing-logo"><SyncoraBrand theme="light" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} /></a>
            <div className="landing-nav-links"><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="/live-demo">Demo</a><a href="#whatsapp">WhatsApp</a><Link to="/pricing">Pricing</Link><Link to="/support">Support</Link></div>
            <div className="landing-nav-actions"><a href={APP_INFO.pcDownloadUrl} className="landing-button landing-button--small"><Download size={17}/> Download Connector</a><Link to="/login" className="landing-login">Sign in</Link></div>
            <button type="button" className="landing-menu" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-controls={menuOpen ? "mobile-navigation" : undefined} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20}/> : <Menu size={20}/>}</button>
        </nav>
        {menuOpen && <nav id="mobile-navigation" className="landing-mobile-menu" aria-label="Explore Syncora"
            onClick={event => { if ((event.target as Element).closest('a')) setMenuOpen(false); }}>
            <h2>Explore</h2>
            <div>
                <a href="#features"><LayoutGrid/>Features</a>
                <a href="#how-it-works"><ListChecks/>How it works</a>
                <a href="/live-demo"><PlayCircle/>Live demo</a>
                <Link to="/pricing"><Tags/>Pricing</Link>
                <a href="#whatsapp"><MessageCircle/>WhatsApp</a>
                <Link to="/vs/livekeeping"><ArrowLeftRight/>Compare</Link>
            </div>
            <h2>Learn &amp; support</h2>
            <div>
                <a href="/guides"><BookOpen/>Tally guides</a>
                <Link to="/guides/tallyprime-setup"><Settings2/>Setup guide</Link>
                <a href="/resources"><Library/>Resources</a>
                <a href="/tools"><Wrench/>Free tools</a>
                <a href="#faq"><HelpCircle/>FAQs</a>
                <Link to="/support"><Headphones/>Support</Link>
                <a href="/hindi"><Languages/>हिंदी</a>
            </div>
            <a className="mobile-download" href={APP_INFO.pcDownloadUrl}><Download/>Download for Windows</a>
        </nav>}</header>
        <main id="overview">
            <section className="sc-hero" aria-labelledby="sc-title">
                <div className="landing-container sc-grid">
                    <div className="sc-copy">
                        <div className="sc-label"><span/> For TallyPrime &amp; Tally.ERP 9</div>
                        <h1 id="sc-title">Tally on mobile <span>and web.</span></h1>
                        <p>Has a customer paid? Open their ledger on your phone. Syncora brings receipts, invoices and stock from your Tally PC to Android and the web.</p>
                        <div className="sc-actions">
                            <a className="landing-button sc-windows" href={APP_INFO.pcDownloadUrl}><Download size={18}/> Download Connector</a>
                            <a className="landing-button sc-mobile-web" href="/login">Open web app</a>
                            <a href="/live-demo" className="landing-button sc-secondary">Try live demo <ArrowRight size={17}/></a>
                        </div>
                        <div className="sc-note"><Check size={16}/><Link to="/login">Start a 90-day free trial</Link> · No card required</div>
                        <div className="sc-shortcuts"><a className="sc-local" href="/download">Windows &amp; Android setup</a><a className="sc-local" lang="hi" href="/hindi">हिंदी में सीखें</a></div>
                    </div>
                    <SyncoraShowcase/>
                </div>
            </section>
            <div className="proof"><div className="landing-container">
                <a href="/trust-center">How your data is handled</a>
                <a href="#try">Try a sample receipt</a>
                <a href="/support">Support · {APP_INFO.supportPhone}</a>
            </div></div>
            <section className="landing-container sc-section trust-panel" aria-labelledby="trust-heading">
                <div>
                    <small>Meet the founder</small>
                    <h2 id="trust-heading">Lavneet Rathi</h2>
                    <p>Founder of Syncora Tech Solutions. Our team in Bhinmal helps you connect Tally, check your first sync and resolve account questions.</p>
                    <address>{APP_INFO.company}<br/>{APP_INFO.officeLocation}</address>
                    <p>{APP_INFO.supportHours}</p>
                    <a href="/about">About our team →</a> <a href={'tel:'+APP_INFO.supportPhone.replace(/\s/g,'')}>Call {APP_INFO.supportPhone}</a>
                </div>
                <div>
                    <small>Before connecting your books</small>
                    <h2>Who can see or change your data?</h2>
                    <p>Choose which Tally company to sync through the Windows connector. Check the last sync time before collecting a payment.</p>
                    <p>Review company access and roles before inviting staff. Reading a ledger leaves the original entries unchanged. Sending a voucher can change your books.</p>
                    <a href="/security">Security</a><a href="/privacy">Privacy</a><a href="/account-deletion">Delete an account</a>
                </div>
            </section>
            <WhatsAppDemo/>
            <SyncoraWalkthrough/>
            <ScreenTour/>
            <section id="how-it-works" className="sc-setup">
                <div className="landing-container sc-section sc-columns">
                    <div><small>How it works</small><h2>From your Tally PC<br/>to your phone.</h2>
                        <Link to="/guides/tallyprime-setup">Read the setup guide <ArrowRight size={17}/></Link><div style={{marginTop:16}}><a href="/download#tour">Watch the setup tour</a></div></div>
                    <ol>
                        <li><Monitor/><div><h3>Install the Windows connector</h3><p><a href={APP_INFO.pcDownloadUrl}>Download Syncora</a> on the PC running TallyPrime or Tally.ERP 9.</p></div></li>
                        <li><Check/><div><h3>Connect your company</h3><p>Open your company in Tally, sign in to the connector and complete the first sync.</p></div></li>
                        <li><Smartphone/><div><h3>Open your dashboard</h3><p>Open Syncora in your <Link to="/login">phone browser</Link> and select the same company. <a href="/download#mobile">Add a home screen shortcut</a>.</p></div></li>
                    </ol>
                </div>
            </section>
            <section className="landing-container plans-home sc-section">
                <div><small>Pricing per account</small><h2>90 days free.</h2><p>No card required. Prices shown exclude 18% GST.</p>
                <Link to="/pricing">Compare plans →</Link></div>
                <div>{[['Monthly','₹159'],['6 months','₹599'],['Yearly','₹999']].map(([term,price])=><div key={term}><span>{term}</span><strong>{price}</strong></div>)}</div>
            </section>
            <section className="landing-container sc-section trust-panel" aria-label="Compare annual plans">
                <div><small>Annual price before GST</small><h2>₹999 per account</h2>
                    <p>₹1,178.82 including 18% GST. Test Syncora for 90 days without a card.</p>
                    <a href="/resources/livekeeping-vs-biz-analyst-vs-syncora">Compare all three apps →</a>
                    <a href="/ca-partners">CA partnership enquiries →</a>
                </div>
                <div><small>Other annual plans · 1 Jan 2027</small>
                    <h3>LiveKeeping</h3><p>₹2,400, ₹3,750 or ₹5,250 plus taxes. Check which plan includes the reports and GST documents you need.</p>
                    <a href="/vs/livekeeping">Compare LiveKeeping →</a>
                    <h3>Biz Analyst</h3><p>₹3,300 per device plus GST. Additional devices cost ₹3,000 each before tax. Check reminder charges separately.</p>
                    <a href="/vs/bizanalyst">Compare Biz Analyst →</a>
                </div>
            </section>
            <SyncoraCustomerVoices/>
            <section id="faq" className="landing-container sc-section sc-columns">
                <div><small>Frequently asked questions</small><h2>Using Tally on mobile</h2><a href={`mailto:${supportEmail}`}>{supportEmail}</a></div>
                <div>{homepageFaqs.map(({question,answer})=><details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
            </section>
            <details className="landing-container guide-drawer"><summary>Browse Tally guides in English and Hindi</summary>
                <div dangerouslySetInnerHTML={{__html:guideDirectory}} /></details>
            <section className="sc-cta"><div className="landing-container">
                <div><h2>Ready to connect Tally?</h2><p>Start on the Windows PC where you run Tally.</p><Link to="/pricing">See plans and pricing <ArrowRight size={16}/></Link></div>
                <Link to="/login" className="landing-button">Start free trial <ArrowUpRight size={18}/></Link>
            </div></section>
        </main>
        <footer className="landing-footer"><div className="landing-container"><div className="landing-footer-top"><div><a href="#top" className="landing-logo"><SyncoraBrand theme="dark" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} /></a><p>TallyPrime and Tally.ERP 9 on Android and web.</p></div><div className="landing-footer-links"><div><strong>Explore</strong><a href="/features">All features</a><a href="/solutions">By business type</a><a href="/tools">Free accounting tools</a><a href="/download">Android and Windows</a><a href="/resources">Resources</a><a href="/for-accountants">For accountants</a></div><div><strong>Compare</strong><a href="/pricing">Pricing</a><a href="/resources/livekeeping-vs-biz-analyst-vs-syncora">Compare apps</a><a href="/vs/livekeeping">vs LiveKeeping</a><a href="/vs/bizanalyst">vs Biz Analyst</a><a href="/product-overview">Product overview</a></div><div><strong>Support</strong><a href="/guides">Tally guides</a><Link to="/guides/tally-sync-troubleshooting">Sync troubleshooting</Link><a href="/resources/enable-tally-odbc-port-9000">ODBC Port 9000 guide</a><a href="/resources/tally-memory-access-violation-fix">MAV error fix</a><Link to="/support">Help &amp; support</Link><a href="#reviews">Share feedback</a><Link to="/about">About</Link><Link to="/contact">Contact</Link></div><div><strong>Legal</strong><Link to="/trust-center">Trust center</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/security">Security</Link><Link to="/refund">Refund policy</Link><Link to="/account-deletion">Account deletion</Link></div></div></div><div className="landing-footer-bottom"><span>© {new Date().getFullYear()} SYNCORA. All rights reserved.</span><span>Tally and TallyPrime are trademarks of their respective owners.</span></div></div></footer>
    </div>;
}
