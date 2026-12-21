import { guideDirectory } from '../../config/guideDirectory.mjs';
import { pageFaqs } from '../../config/searchPages.mjs';

export default function PricingQuestions() {
    return <>
        <section className="pricing-answers">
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
