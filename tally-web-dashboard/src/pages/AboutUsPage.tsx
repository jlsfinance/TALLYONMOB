import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { APP_INFO } from '../config/appInfo';
import { pricingLine } from '../config/searchPages.mjs';
import PublicPageLayout from '../components/common/PublicPageLayout';

export default function AboutUsPage() {
    return (
        <PublicPageLayout
            badge="Bhinmal, Rajasthan"
            title="About Syncora Tech Solutions"
            description="Lavneet Rathi founded Syncora Tech Solutions. We build Syncora for business owners and accountants who need to check their books away from the office."
            canonicalPath="/about"
            icon={Info}
        >
            <section className="pf-card">
                <h2 id="product-facts">Why we built Syncora</h2>
                <p>Imagine you’re about to collect a payment. The customer says they paid this morning, but the receipt is on the office computer. You need to see the entry before you ask them to pay again.</p>
                <p>That’s the problem we set out to solve. Syncora connects the TallyPrime or Tally.ERP 9 installation your accountant already uses to a dashboard you can open on your phone or in a browser.</p>
                <p>Syncora is our app. TallyOnMob is our website, <Link to="/">tallyonmob.com</Link>. We are independent of Tally Solutions.</p>
            </section>

            <section className="pf-card">
                <h2>How to reach our team</h2>
                <p>Our office is at {APP_INFO.officeLocation}. Our support team helps with connector setup, account access and billing. We’re available {APP_INFO.supportHours}.</p>
                <p>Email <a href={`mailto:${APP_INFO.supportEmail}`}>{APP_INFO.supportEmail}</a> or <Link to="/contact">call or message us</Link>. For privacy requests, see <Link to="/privacy">how we handle your data</Link> or <Link to="/account-deletion">request account deletion</Link>.</p>
            </section>

            <section className="pf-card">
                <h2>What you control</h2>
                <h3 id="sync-timing">When a payment appears</h3>
                <p>You choose which company to connect on your Windows PC. If the last sync ran at 10:00 and a receipt was entered at 10:15, the receipt appears after the next successful sync. <Link to="/guides/tally-sync-troubleshooting">Check a delayed sync</Link>.</p>
                <h3 id="write-back">Who can change your books</h3>
                <p>Reading a report leaves the original entries unchanged. A user with permission can send a <Link to="/guides/tally-voucher-entry-on-mobile">voucher</Link> or update a party phone number through the connector.</p>
                <h3 id="plan-cost">What we charge</h3>
                <p>{pricingLine} <Link to="/pricing">Compare plans</Link>.</p>
            </section>

            <section className="pf-card">
                <h2 id="guide-sources">How to check a Syncora guide</h2>
                <p>Syncora publishes the <a href="/resources">resource guides</a>. The date on a guide records a content update. Examples use sample amounts, and the <a href="/live-demo?view=ledger">read-only ledger demo</a> uses separate sample records.</p>
                <p>For Tally settings, follow the linked TallyHelp instructions for your release. To <a href="/contact">report a correction</a>, include the guide URL, your software version and the step that differed. Leave out customer records, passwords and company backups.</p>
            </section>
        </PublicPageLayout>
    );
}
