import { Target, Zap, Shield, Users, Globe, TrendingUp, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { pricingLine } from '../config/searchPages.mjs';
import PublicPageLayout from '../components/common/PublicPageLayout';

const FEATURES = [
    { icon: Zap, title: 'Windows Connector', desc: 'Sync company data from the Windows PC running Tally.' },
    { icon: Shield, title: 'Account Access', desc: 'Sign in to view the companies connected to your account.' },
    { icon: Globe, title: 'Access Anywhere', desc: 'Desktop, mobile, tablet — your data everywhere.' },
    { icon: TrendingUp, title: 'Business Reports', desc: 'Review sales, purchases, stock and balances after sync.' },
    { icon: Users, title: 'Multi-user', desc: 'Team access with role-based permissions.' },
    { icon: Target, title: 'Vouchers and Ledgers', desc: 'Look up vouchers and review customer and supplier balances.' },
];

const AUDIENCE = [
    'Business owners who travel and need to check synced financial data',
    'Accountants managing multiple client companies',
    'CA firms requiring remote Tally access for audits',
    'Sales teams needing instant invoice access on mobile',
    'Decision-makers who want dashboards on the go',
    'Enterprises with multi-location Tally deployments',
];

export default function AboutUsPage() {
    return (
        <PublicPageLayout
            badge="About Syncora"
            title="About Syncora"
            description="Syncora connects the Tally computer in your office to the phone you carry on customer visits. It works with TallyPrime and Tally.ERP 9."
            canonicalPath="/about"
            icon={Info}
        >
            <section className="pf-card">
                <h2 id="product-facts">What is Syncora?</h2>
                <p>Syncora is an independent mobile and web dashboard for TallyPrime and Tally.ERP 9. You keep your books in Tally on Windows. The <Link to="/guides/tallyprime-setup">Windows connector</Link> syncs the selected company so you can check reports on Android or in a browser.</p>
                <h3 id="sync-timing">Can I see a payment as soon as it is entered?</h3>
                <p>A new payment appears after a successful sync that includes it. If a receipt was entered at 10:15 and the last sync finished at 10:00, <Link to="/guides/tally-sync-troubleshooting">check the next sync</Link> before calling the customer.</p>
                <h3 id="write-back">Can Syncora change my Tally data?</h3>
                <p>Viewing a report leaves the books unchanged. With permission, sending a <Link to="/guides/tally-voucher-entry-on-mobile">mobile voucher</Link> or updating a party phone number can write to Tally through the connector. Check the result in Tally before repeating an entry.</p>
                <h3 id="plan-cost">How much does Syncora cost?</h3>
                <p>{pricingLine} <Link to="/pricing">Compare plans</Link>.</p>
            </section>

            <section className="pf-card">
                <h2>Before you ask a customer to pay</h2>
                <p>Open their ledger, check when the company last synced and look for the latest receipt. If someone at the office just recorded a payment, run the connector again before quoting the balance. You can practice with the sample company in our <a href="/live-demo?view=ledger">ledger demo</a>.</p>
            </section>

            <section className="pf-card">
                <h2>What you can check</h2>
                <div className="pf-about-grid">
                    {FEATURES.map(({ icon: Icon, title, desc }) => (
                        <div key={title} className="pf-about-tile">
                            <Icon size={20} />
                            <strong>{title}</strong>
                            <span>{desc}</span>
                        </div>
                    ))}
                </div>
            </section>

            <section className="pf-card">
                <h2>Built for</h2>
                <ul className="pf-audience">
                    {AUDIENCE.map((item) => <li key={item}>{item}</li>)}
                </ul>
            </section>

            <section className="pf-card">
                <h2 id="guide-sources">How to check a Syncora guide</h2>
                <p>Syncora publishes the <a href="/resources">resource guides</a>. The date on a guide records a content update. Examples use sample amounts, and the <a href="/live-demo?view=ledger">read-only ledger demo</a> uses separate sample records.</p>
                <p>For Tally settings, follow the linked TallyHelp instructions for your release. To <a href="/contact">report a correction</a>, include the guide URL, your software version and the step that differed. Leave out customer records, passwords and company backups.</p>
            </section>

            <section className="pf-card">
                <h2>Explore Syncora</h2>
                <p>
                    <Link to="/product-overview">Product overview</Link> ·{' '}
                    <Link to="/pricing">Pricing (90-day trial)</Link> ·{' '}
                    <Link to="/guides/tallyprime-setup">TallyPrime setup</Link> ·{' '}
                    <Link to="/guides/tally-whatsapp-automation">WhatsApp automation</Link> ·{' '}
                    <Link to="/vs/livekeeping">Syncora vs LiveKeeping</Link> ·{' '}
                    <Link to="/vs/bizanalyst">Syncora vs Biz Analyst</Link> ·{' '}
                    <a href="/resources">TallyPrime resources</a> ·{' '}
                    <Link to="/contact">Contact support</Link>
                </p>
            </section>
        </PublicPageLayout>
    );
}
