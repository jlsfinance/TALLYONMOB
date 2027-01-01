import { pricingLine, supportEmail } from '../../config/searchPages.mjs';
import { Link } from 'react-router-dom';

export default function PublicPricingIntro() {
  return (
    <section className="subscription-section-heading">
      <div>
      <h2>Syncora plans and free trial</h2>
      <p>{pricingLine}</p>
      <a href={`mailto:${supportEmail}`}>{supportEmail}</a> · <a href="/guides">Browse Tally guides</a> · <Link to="/guides/tallyprime-setup">How to connect TallyPrime</Link> · <Link to="/product-overview">Explore included features</Link>
      <p><a href="/hindi/pricing" lang="hi">ऐप की कीमत और GST हिंदी में समझें</a></p>
      </div>
    </section>
  );
}
