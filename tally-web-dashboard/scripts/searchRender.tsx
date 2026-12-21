import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { Link } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server.js';
import SyncoraLandingPage from '../src/pages/SyncoraLandingPage';
import SyncoraGuidePage from '../src/pages/SyncoraGuidePage';
import AboutUsPage from '../src/pages/AboutUsPage';
import SupportPage from '../src/pages/SupportPage';
import ContactUsPage from '../src/pages/ContactUsPage';
import PrivacyPolicyPage from '../src/pages/PrivacyPolicyPage';
import TermsPage from '../src/pages/TermsPage';
import RefundPolicyPage from '../src/pages/RefundPolicyPage';
import SecurityPage from '../src/pages/SecurityPage';
import TrustCenterPage from '../src/pages/TrustCenterPage';
import AccountDeletionPage from '../src/pages/AccountDeletionPage';
import PublicPricingIntro from '../src/components/common/PublicPricingIntro';
import { pageFaqs } from '../src/config/searchPages.mjs';
import { APP_INFO } from '../src/config/appInfo';

const pages = {
    '/': [SyncoraLandingPage, 'SyncoraLandingPage'],
    '/syncora': [SyncoraLandingPage, 'SyncoraLandingPage'],
    '/about': [AboutUsPage, 'AboutUsPage'],
    '/support': [SupportPage, 'SupportPage'],
    '/contact': [ContactUsPage, 'ContactUsPage'],
    '/privacy': [PrivacyPolicyPage, 'PrivacyPolicyPage'],
    '/terms': [TermsPage, 'TermsPage'],
    '/refund': [RefundPolicyPage, 'RefundPolicyPage'],
    '/security': [SecurityPage, 'SecurityPage'],
    '/trust-center': [TrustCenterPage, 'TrustCenterPage'],
    '/account-deletion': [AccountDeletionPage, 'AccountDeletionPage'],
    '/product-overview': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-sync-troubleshooting': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tallyprime-setup': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-voucher-entry-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-day-book-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-payment-reminder': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-gst-report-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-ledger-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-outstanding-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-stock-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-mobile-hindi': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-invoice-pdf-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-whatsapp-automation': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-reports-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/guides/tally-erp-9-on-mobile': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/for-accountants': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/vs/livekeeping': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/vs/bizanalyst': [SyncoraGuidePage, 'SyncoraGuidePage'],
    '/pricing': [PricingPreview, 'SubscriptionPage'],
} as const;

const pricingTiers = [
    ['90-Day Free Trial', '₹0', '90 days', 'Full access across Windows Connector, Android & Web — no card needed'],
    ['Monthly Plan', '₹159 + 18% GST', '30 days', 'Ideal for short audit reviews or monthly flexibility per account'],
    ['6 Months Plan', '₹599 + 18% GST', '180 days', 'Lower effective monthly rate for growing businesses per account'],
    ['Yearly Plan', '₹999 + 18% GST', '365 days', 'Full financial year coverage per account across mobile & browser'],
];

function PricingPreview() {
    const pricingFaqs = pageFaqs['/pricing'] || [];
    return (
        <main className="subscription-page">
            <div className="subscription-wrap">
                <header className="subscription-nav">
                    <Link to="/">Syncora home</Link> · <Link to="/product-overview">Overview</Link> · <Link to="/vs/livekeeping">Compare vs LiveKeeping</Link> · <Link to="/vs/bizanalyst">Compare vs Biz Analyst</Link>
                </header>
                <h1>Syncora Pricing &amp; 90-Day Free Trial</h1>
                <PublicPricingIntro />
                <p>
                    <Link to="/login">Start 90-day free trial</Link> · <a href={APP_INFO.pcDownloadUrl}>Download Windows Connector</a>
                </p>

                <section>
                    <h2>Plans and INR Pricing</h2>
                    <table>
                        <thead>
                            <tr>
                                <th>Plan</th>
                                <th>Price</th>
                                <th>Validity</th>
                                <th>Included access</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pricingTiers.map(([plan, price, validity, notes]) => (
                                <tr key={plan}>
                                    <td>{plan}</td>
                                    <td>{price}</td>
                                    <td>{validity}</td>
                                    <td>{notes}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>

                <section>
                    <h2>What the 90-day trial includes</h2>
                    <p>Every new Syncora account starts with a 90-day trial that runs the full product: the Windows connector, synced companies, the Android app, period-accurate Trial Balance/P&amp;L/Balance Sheet, automated WhatsApp bill PDFs, and the web dashboard. No feature is held back during the trial, no card is needed, and the trial never auto-charges.</p>
                </section>
                <section>
                    <h2>Per-account pricing vs per-phone pricing</h2>
                    <p>Prices apply per account. For one account, twelve separate 30-day plans cost ₹1,908 for 360 days. One annual plan costs ₹999. Both prices exclude GST. Confirm team permissions and account requirements before choosing a plan.</p>
                </section>
                <section>
                    <h2>Which actions can change Tally?</h2>
                    <p>One account connects the TallyPrime or Tally.ERP 9 companies you sync from the Windows connector over port 9000. Reading reports does not change Tally. Sending vouchers or updating a party phone number can write back through the connector.</p>
                </section>

                {pricingFaqs.length > 0 && (
                    <section>
                        <h2>Pricing FAQs</h2>
                        {pricingFaqs.map((faq) => (
                            <div key={faq.question}>
                                <h3>{faq.question}</h3>
                                <p>{faq.answer}</p>
                            </div>
                        ))}
                    </section>
                )}

                <p>
                    <Link to="/guides/tallyprime-setup">Connect TallyPrime first</Link> ·{' '}
                    <Link to="/guides/tally-whatsapp-automation">WhatsApp automation</Link> ·{' '}
                    <Link to="/guides/tally-reports-on-mobile">Tally reports on mobile</Link> ·{' '}
                    <Link to="/refund">Refund policy</Link> ·{' '}
                    <Link to="/contact">Ask a question</Link>
                </p>
            </div>
        </main>
    );
}

export function renderSearchPage(path: string) {
    const [Page, file] = pages[path as keyof typeof pages];
    return {
        file: `src/pages/${file}.tsx`,
        markup: Page === SyncoraLandingPage ? renderToString(<StaticRouter location={path}><SyncoraLandingPage standalone /></StaticRouter>) : renderToStaticMarkup(<StaticRouter location={path}><Page /></StaticRouter>),
    };
}
