import { siteOrigin, supportEmail } from '../config/searchPages.mjs';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Mail } from 'lucide-react';
import SEO from '../components/common/SEO';
import SyncoraBrand from '../components/common/SyncoraBrand';
import './PrivacyPages.css';

const email = supportEmail;
const subject = encodeURIComponent('SYNCORA account deletion request');
const body = encodeURIComponent('Hello,\n\nI would like to request deletion of my Syncora account and associated data.\n\nRegistered email: \nCompany name (optional): \n\nPlease let me know the verification steps.');

export default function AccountDeletionPage() {
    return <div className="privacy-page"><SEO title="Account Deletion | Syncora" description="Request deletion of your SYNCORA TallyOnMobile account and associated data." canonical={siteOrigin + '/account-deletion'} ogUrl={siteOrigin + '/account-deletion'}/>
        <header className="privacy-header"><Link to="/" className="privacy-brand"><SyncoraBrand theme="light" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} /></Link><Link to="/privacy" className="privacy-header-link"><ArrowLeft size={15}/> Privacy policy</Link></header>
        <main className="privacy-main"><div className="privacy-hero"><div><span className="privacy-kicker">YOUR ACCOUNT, YOUR CHOICE</span><h1>Delete your Syncora account</h1><p>Syncora Tech Solutions operates the Syncora app and its website, tallyonmob.com. You can ask us to delete your Syncora account and associated data by email. You do not need to sign in to make a request.</p><div className="privacy-meta">Last updated: 29 October 2026</div></div><div className="privacy-hero-icon"><Mail size={36}/></div></div>
            <section className="privacy-delete"><div><span className="privacy-kicker">START A REQUEST</span><h2>Email our support team</h2><p>Send your request from your registered email address. Include your company name if useful, and tell us that you want to delete your account and associated data. Never include your password.</p></div><a className="privacy-button" href={`mailto:${email}?subject=${subject}&body=${body}`}><Mail size={17}/> Email deletion request <ArrowRight size={16}/></a></section>
            <section className="privacy-section"><div className="privacy-section-title"><span>1</span><div><small>HOW IT WORKS</small><h2>Verification and deletion</h2></div></div><p>Our support team will contact you to verify account ownership and clarify any shared company access. After verification, the request covers your account and associated user data, including profile and contact details and removable synced or entered business data. We will explain the expected processing time and any exceptions when responding.</p><p>Deleting your SYNCORA account does not delete the original books in your local Tally installation. Uninstalling the app alone does not delete your cloud account.</p></section>
            <section className="privacy-section"><div className="privacy-section-title"><span>2</span><div><small>DATA RETENTION</small><h2>Information that may be retained</h2></div></div><p>Some records may need to be retained for legal, accounting, security, fraud-prevention or dispute-resolution reasons. Backup removal may follow a separate schedule. We will explain what applies and the relevant retention period in our response; please contact us if you need this information before requesting deletion.</p></section>
            <section className="privacy-section"><h2>Need help?</h2><p>If you cannot access your registered email, contact support and we will explain the verification options.</p><a className="privacy-email" href={`mailto:${email}`}>{email} <ArrowRight size={15}/></a></section>
        </main><footer className="privacy-footer">© Syncora Tech Solutions <span><Link to="/privacy">Privacy</Link><Link to="/account-deletion">Account deletion</Link><Link to="/support">Support</Link></span></footer></div>;
}
