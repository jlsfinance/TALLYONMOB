import CustomerReviews from './CustomerReviews';
import { guideDirectory } from '../../config/guideDirectory.mjs';
import { pageFaqs } from '../../config/searchPages.mjs';

export default function PricingQuestions() {
    return <>
        <section className="pricing-answers">
            <h2>Which plan fits your business?</h2>
            <p>Two six-month purchases cost ₹1,198 before tax. A year costs ₹999, saving ₹199 per account if you need the full year.</p>
            <p><a href="/hindi/pricing">कीमत हिंदी में देखें</a> · <a href="/vs/bizanalyst">Compare Biz Analyst</a> · <a href="/vs/livekeeping">Compare LiveKeeping</a></p>
            <CustomerReviews page="/pricing"/>
            <h2>Pricing FAQs</h2>
            {pageFaqs['/pricing'].map(({question,answer}) => (
                <article key={question}>
                    <h3>{question}</h3>
                    <p>{answer}</p>
                </article>
            ))}
        </section>
        <div dangerouslySetInnerHTML={{__html:guideDirectory}} />
    </>;
}
