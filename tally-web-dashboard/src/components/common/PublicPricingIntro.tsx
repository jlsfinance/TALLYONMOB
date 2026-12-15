import { Link } from 'react-router-dom';
import { pricingInquiry, signupPath } from '../../config/publicSales.mjs';

export default function PublicPricingIntro({ showTrial = true }) {
  return (
    <section className="subscription-section-heading">
      <div>
        <h2>{showTrial ? 'Try Syncora free for 90 days' : 'Syncora plans'}</h2>
        <p>One account covers Android and web. Connect the Windows PC running TallyPrime or Tally.ERP 9.</p>
        {showTrial && <>
          <div className="subscription-trial-options">
            <Link to={signupPath}>Start free trial</Link>
            <a href="/live-demo">Try demo without login</a>
            <a href={pricingInquiry} data-inquiry="pricing" target="_blank" rel="noopener noreferrer">Ask about plans on WhatsApp</a>
          </div>
          <p>No card required. Already registered? <Link to="/login">Sign in</Link></p>
        </>}
        <div className="subscription-setup-links">
          <Link to="/guides/tallyprime-setup">How to connect TallyPrime</Link>
          {showTrial && <a href="/api/connector-download">Download Windows Connector</a>}
          <Link to="/product-overview">Explore features</Link>
        </div>
      </div>
    </section>
  );
}
