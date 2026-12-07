import { Target, Zap, Shield, Users, Globe, TrendingUp, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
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
            title="About SYNCORA TallyOnMobile"
            description="We are on a mission to make Tally data accessible to every business owner, accountant and decision-maker — anytime, anywhere."
            canonicalPath="/about"
            icon={Info}
        >
            <section className="pf-card">
                <h2>Our mission</h2>
                <p>Tally is the backbone of Indian accounting, but reaching your financial data has meant sitting at one desktop. SYNCORA TallyOnMobile bridges that gap: your original books stay in Tally, the Windows connector syncs the selected company, and you open it in Syncora on your phone or browser.</p>
            </section>

            <section className="pf-card">
                <h2>Why SYNCORA TallyOnMobile?</h2>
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
