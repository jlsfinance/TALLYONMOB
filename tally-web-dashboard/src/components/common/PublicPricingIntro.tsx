import { Link } from 'react-router-dom';

export default function PublicPricingIntro() {
  return (
    <section className="subscription-section-heading">
      <div>
      <h2>Syncora plans and free trial</h2>
      <p>Try Syncora for 90 days. Plans cover one account across Android and web. Compare 30, 180 and 365 days of access below.</p>
      <a href="/guides">Browse Tally guides</a> · <Link to="/guides/tallyprime-setup">How to connect TallyPrime</Link> · <Link to="/product-overview">Explore included features</Link>
      </div>
    </section>
  );
}
