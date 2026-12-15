import { signupPath } from '../config/publicSales.mjs';
import { useEffect, useState } from 'react';
import { Link as RouterLink, type LinkProps } from 'react-router-dom';
import { Moon, Sun, PlayCircle, Sparkles, ArrowRight, ArrowUpRight, BarChart3, Boxes, Check, ChevronDown, Download, FileText, Menu, MessageCircle, Monitor, Smartphone, Users, X } from 'lucide-react';
import { APP_INFO } from '../config/appInfo';
import { homepageFaqs } from '../config/searchPages.mjs';
import SyncoraBrand from '../components/common/SyncoraBrand';
import SyncoraShowcase from './SyncoraShowcase';
import SyncoraCustomerVoices from './SyncoraCustomerVoices';
import SyncoraWalkthrough from './SyncoraWalkthrough';
import SyncPath from './SyncPath';
import './SyncoraLandingPage.css';
import './SyncoraMotion.css';
import { ProductTour, PlanComparison, PartnerInvite, MobileActions } from './SyncoraProductTour';
import './SyncoraTour.css';
import { WorkflowCheck, DemoBooking } from './SyncoraDiscovery';
import './SyncoraGrowth.css';
import './SyncoraStudio.css';

const taxOneUrl = 'https://taxone.tallyonmob.com/';

function TaxOneSpotlight() {
    return <section id="taxone" className="sc-ai landing-container" aria-labelledby="ai-heading">
        <div>
            <small><Sparkles size={17}/> Syncora AI+ &nbsp; / &nbsp; TaxOne</small>
            <h2 id="ai-heading">From PDF to Tally entry.</h2>
            <p>Upload a bank statement or an invoice photo in TaxOne. Check the extracted amounts and ledger names before importing entries into TallyPrime or Tally.ERP 9.</p>
            <a className="landing-button" href={taxOneUrl} target="_blank" rel="noopener noreferrer">Open TaxOne <ArrowUpRight size={17}/></a>
        </div>
        <div className="ai-stack" aria-hidden="true">
            <div className="ai-slip"><FileText/> Bank statement.pdf</div>
            <div className="ai-sheet">
                <b><Sparkles/> Review entry</b>
                <div>Transaction <strong>Receipt</strong></div>
                <div>Party <strong>Aarna Traders</strong></div>
                <div>Amount <strong>₹24,600.00</strong></div>
            </div>
        </div>
    </section>;
}

const features = [
    [Users, 'Party ledgers', 'Match receipts against invoices and see what a customer still owes before you send a reminder.', '/guides/tally-ledger-on-mobile'],
    [FileText, 'Invoice PDFs', 'Find a sales voucher, choose the fields to print and share the invoice with a UPI payment QR.', '/guides/tally-invoice-pdf-on-mobile'],
    [Boxes, 'Stock on hand', 'Check available quantities and review recent purchases before you confirm an order.', '/guides/tally-stock-on-mobile'],
    [MessageCircle, 'WhatsApp billing', 'Share voucher PDFs with customers and set up reports for the business owner.', '/guides/tally-whatsapp-automation'],
    [BarChart3, 'Financial reports', 'Review your day book, trial balance, profit and loss statement or balance sheet for a selected period.', '/guides/tally-reports-on-mobile'],
    [Monitor, 'Multiple companies', 'Switch between connected Tally companies and review each set of books separately.', '/for-accountants'],
] as const;

// Standalone public HTML pages use real navigations so guides work without the app router.
function PublicLink({to, ...props}: LinkProps) {
    return <RouterLink reloadDocument to={to} {...props} />;
}

export default function SyncoraLandingPage({ standalone = false } = {}) {
    const Link = standalone ? PublicLink : RouterLink;
    const [menuOpen, setMenuOpen] = useState(false);
    const [dark,setDark] = useState(false);
    useEffect(()=>{try {setDark(localStorage.getItem('syncora.landing.theme')==='dark')} catch {}},[]);
    const switchTheme = ()=>{
        try {localStorage.setItem('syncora.landing.theme',dark?'light':'dark')} catch {}
        setDark(!dark);
    };
    return <div className="landing" data-dark={dark} id="top"  onKeyDown={e=>{if(e.key==='Escape')setMenuOpen(false)}}>
        <a href="#overview" className="sc-skip">Skip to content</a>
        <header className="landing-header"><nav className="landing-nav" aria-label="Main navigation">
            <a href="#top" className="landing-logo"><SyncoraBrand theme={dark?'dark':'light'} subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} /></a>
            <div className="landing-nav-links"><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="/live-demo">Live demo</a><a href="#taxone">TaxOne AI+</a><Link to="/pricing">Pricing</Link><Link to="/support">Support</Link></div>
            <div className="landing-nav-actions"><Link to="/login" className="landing-login">Sign in</Link><Link to={signupPath} className="landing-button landing-button--small">Start free</Link></div>
            <button type="button" className="sc-theme" aria-label={dark?'Use light theme':'Use dark theme'} onClick={switchTheme}>{dark?<Sun size={19}/>:<Moon size={19}/>}</button>
            <button type="button" className="landing-menu" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20}/> : <Menu size={20}/>}</button>
        </nav>{menuOpen && <div className="landing-mobile-menu"><a href="#features" onClick={() => setMenuOpen(false)}>Features</a><a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a><a href="#taxone" onClick={() => setMenuOpen(false)}>TaxOne AI+</a><a href="#reviews" onClick={() => setMenuOpen(false)}>Reviews &amp; stories</a><a href="#faq" onClick={() => setMenuOpen(false)}>FAQs</a><Link to="/pricing" onClick={() => setMenuOpen(false)}>Pricing</Link><Link to="/guides/tallyprime-setup" onClick={() => setMenuOpen(false)}>Guides</Link><a href="/resources" onClick={() => setMenuOpen(false)}>Resources</a><a href="/live-demo">Live demo</a><a href="/tools">Free tools</a><a href="/hindi">हिंदी</a><Link to="/vs/livekeeping" onClick={() => setMenuOpen(false)}>Compare</Link><Link to="/support">Support</Link><a href={APP_INFO.pcDownloadUrl}>Download for Windows</a><Link to="/login">Sign in / Get started <ArrowRight size={15}/></Link></div>}</header>
        <main id="overview">
            <section className="sc-hero" aria-labelledby="sc-title">
                <div className="landing-container sc-grid">
                    <div className="sc-copy">
                        <div className="sc-label">For TallyPrime &amp; Tally.ERP 9</div>
                        <h1 id="sc-title">Tally on mobile <span>and web.</span></h1>
                        <p>Check sales, stock and outstanding payments. Share invoices on WhatsApp, straight from your phone.</p>
                        <div className="sc-actions">
                            <a className="landing-button" href={APP_INFO.pcDownloadUrl} aria-label="Download Connector for your Windows PC">
                                <Download size={19} aria-hidden="true"/> Download Connector
                            </a>
                            <a className="sc-play" href="#tour"><PlayCircle size={21}/> Watch Hindi demo</a>
                        </div>
                        <div className="sc-note"><a href="/download">Windows setup</a> · <Link to={signupPath}>Try free for 90 days</Link> · No card needed</div>
                    </div>
                    <SyncoraShowcase/>
                </div>
            </section>
            <nav className="landing-container sc-jump" aria-label="Explore Syncora">
                <a href="#try">Try a sale <ArrowRight size={15}/></a>
                <a href="#book-demo"><MessageCircle size={16}/> Book a demo on WhatsApp</a>
                <a href="/hindi" lang="hi">हिंदी में सीखें <ArrowRight size={15}/></a>
            </nav>
            <ProductTour/>
            <SyncoraWalkthrough/>
            <nav className="landing-container sc-tools" aria-label="Popular tools"><a href="/tools">Free tools <ArrowRight size={16}/></a><a href="/tools/discount-calculator">Discount calculator</a><a href="/tools/gst-calculator">GST calculator</a><a href="/tools/tally-invoice-generator">Invoice generator</a><a href="/tools/ledger-statement-generator">Ledger PDF</a><a href="/tools/upi-qr-code-generator">UPI QR generator</a></nav>
            <section id="features" className="landing-container sc-section">
                <div className="sc-intro"><div><small>Inside Syncora</small><h2>Your working day, in one app.</h2></div><Link to="/product-overview">Explore all features <ArrowRight size={17}/></Link></div>
                <div className="sc-features">{features.map(([Icon,title,body,path])=>
                    <Link to={path} key={title}><Icon/><ArrowUpRight size={18}/><h3>{title}</h3><p>{body}</p></Link>)}</div>
            </section>
            <TaxOneSpotlight/>
            <section id="how-it-works" className="sc-setup">
                <div className="landing-container sc-section sc-columns">
                    <div className="sc-setup-story"><small>How it works</small><h2>From your Tally PC<br/>to your phone.</h2>
                        <SyncPath/>
                        <div className="sc-setup-links">
                            <Link to="/guides/tallyprime-setup">Read the setup guide <ArrowRight size={16}/></Link>
                            <a href="#tour">Watch the full demo</a>
                        </div>
                    </div>
                    <ol>
                        <li><Monitor/><div><h3>Install the Windows connector</h3><p><a href={APP_INFO.pcDownloadUrl}>Download Syncora</a> on the PC running TallyPrime or Tally.ERP 9.</p></div></li>
                        <li><Check/><div><h3>Connect your company</h3><p>Open your company in Tally, sign in to the connector and complete the first sync.</p></div></li>
                        <li><Smartphone/><div><h3>Open your dashboard</h3><p>Sign in on <a href={APP_INFO.playStoreUrl}>Android</a> or in your <Link to="/login">browser</Link> and select the same company.</p></div></li>
                    </ol>
                </div>
            </section>
            <WorkflowCheck/>
            <PlanComparison/>
            <DemoBooking/>
            <PartnerInvite/>
            <SyncoraCustomerVoices/>
            <section id="faq" className="landing-container sc-section sc-columns">
                <div><small>Frequently asked questions</small><h2>Using Tally on mobile</h2><Link to="/support">Contact support <ArrowRight size={17}/></Link></div>
                <div>{homepageFaqs.map(({question,answer})=><details key={question}>
                    <summary>{question}<ChevronDown size={18}/></summary><p>{answer}</p>
                </details>)}</div>
            </section>
            <section className="sc-cta"><div className="landing-container">
                <div><h2>Try Syncora free for 90 days.</h2><p>₹159 for 30 days or ₹999 a year per account, plus GST.</p><Link to="/pricing">See plans and pricing <ArrowRight size={16}/></Link></div>
                <Link to={signupPath} className="landing-button">Start free trial <ArrowUpRight size={18}/></Link>
            </div></section>
        </main>
        <MobileActions/>
        <footer className="landing-footer"><div className="landing-container"><div className="landing-footer-top"><div><a href="#top" className="landing-logo"><SyncoraBrand theme="dark" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} /></a><p>TallyPrime and Tally.ERP 9 on Android and web.</p></div><div className="landing-footer-links"><div><strong>Explore</strong><a href={taxOneUrl}>TaxOne · Bank statements to Tally</a><a href="/features">All features</a><a href="/guides/tally-mobile-hindi" lang="hi">मोबाइल पर टैली</a><a href="/solutions">By business type</a><a href="/tools">Free accounting tools</a><a href="/download">Android and Windows</a><a href="/resources">TallyPrime resources</a><a href="/resources/livekeeping-vs-biz-analyst-vs-syncora">Compare Tally mobile apps</a><Link to="/vs/livekeeping">Syncora vs LiveKeeping</Link><Link to="/vs/bizanalyst">Syncora vs Biz Analyst</Link><Link to="/product-overview">What is Syncora?</Link><Link to="/pricing">Pricing (90-day trial)</Link><Link to="/guides/tallyprime-setup">TallyPrime setup</Link><Link to="/guides/tally-ledger-on-mobile">Party ledger guide</Link><Link to="/guides/tally-outstanding-on-mobile">Customer dues</Link><Link to="/guides/tally-stock-on-mobile">Stock guide</Link><Link to="/guides/tally-whatsapp-automation">WhatsApp automation</Link><Link to="/guides/tally-reports-on-mobile">Tally reports on mobile</Link><Link to="/guides/tally-erp-9-on-mobile">Tally.ERP 9 on mobile</Link><Link to="/for-accountants">For accountants</Link></div><div><strong>Support</strong><a href="#reviews">Reviews &amp; stories</a><Link to="/guides/tally-sync-troubleshooting">Sync troubleshooting</Link><a href="/resources/enable-tally-odbc-port-9000">ODBC Port 9000 guide</a><a href="/resources/tally-memory-access-violation-fix">MAV error fix</a><Link to="/support">Help &amp; support</Link><Link to="/about">About</Link><Link to="/contact">Contact</Link></div><div><strong>Legal</strong><Link to="/trust-center">Trust center</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/security">Security</Link><Link to="/refund">Refund policy</Link><Link to="/account-deletion">Account deletion</Link></div></div></div><div className="landing-footer-bottom"><span>© {new Date().getFullYear()} SYNCORA. All rights reserved.</span><span>Tally and TallyPrime are trademarks of their respective owners.</span></div></div></footer>
    </div>;
}
