import { guideDirectory } from '../../config/guideDirectory.mjs';
import { Link } from 'react-router-dom';

export default function PublicPricingIntro() {
  return (
    <section className="subscription-section-heading">
      <div>
      <h2>Syncora plans and free trial</h2>
      <p>90-day free trial, then ₹159/month, ₹599/6 months, ₹999/year + 18% GST per account. No card needed for the trial.</p>
      <Link to="/guides/tallyprime-setup">How to connect TallyPrime</Link> · <Link to="/product-overview">Explore included features</Link>
      <div dangerouslySetInnerHTML={{ __html: guideDirectory }} />
      </div>
    </section>
  );
}
