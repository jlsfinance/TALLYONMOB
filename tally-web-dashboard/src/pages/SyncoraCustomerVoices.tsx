import { useRef, useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, MessageCircle, X } from 'lucide-react';
import { APP_INFO } from '../config/appInfo';
import { publishedReviews, publishedStories } from '../config/customerVoices';

type Kind = 'review' | 'story';

const workflows = [
    {
        label: 'For wholesalers',
        title: 'A customer says the bill is paid. What do you check?',
        text: 'Open the party ledger and check the last sync. Match the receipt date and amount, then look for returns or credit notes. If the customer needs the full picture, share the statement for that period.',
        result: 'The customer can see the sale and the payment together on one statement.',
        link: '/guides/tally-outstanding-on-mobile',
        action: 'Check a customer balance',
    },
    {
        label: 'For retailers',
        title: 'A buyer needs another copy of last month’s bill.',
        text: 'Find the original sale by date, customer and amount. Open the invoice, check the items and confirm the WhatsApp number before sharing the PDF.',
        result: 'The buyer gets a copy of the original invoice. There’s no second sale to reconcile.',
        link: '/guides/tally-invoice-pdf-on-mobile',
        action: 'Share an invoice PDF',
    },
];

export default function SyncoraCustomerVoices() {
    const dialog = useRef<HTMLDialogElement>(null);
    const [kind, setKind] = useState<Kind>('review');
    const [draft, setDraft] = useState('');
    const [copied, setCopied] = useState('');
    const story = kind === 'story';
    const subject = story ? 'My Syncora customer story' : 'My Syncora review';
    function open(next: Kind) {
        dialog.current?.querySelector('form')?.reset();
        setKind(next);
        setDraft('');
        setCopied('');
        dialog.current?.showModal();
    }
    function prepare(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        for (const input of e.currentTarget.querySelectorAll('textarea')) {
            if (!input.value.trim()) {
                input.value = '';
                input.reportValidity();
                return;
            }
        }
        const form = new FormData(e.currentTarget);
        const value = (name: string) => String(form.get(name) || '').trim();
        const allowed = form.has('permission');
        setDraft([
            subject,
            story ? 'Before: ' + value('before') : 'Rating: ' + value('rating') + '/5',
            (story ? 'How I used Syncora: ' : 'My review: ') + value('experience'),
            story ? 'What changed: ' + value('result') : '',
            allowed ? 'Approved public attribution: ' + (value('name') || 'Anonymous') : '',
            allowed ? 'I allow Syncora to publish this text with the attribution above.' : 'Private feedback only. Do not publish.',
        ].filter(Boolean).join('\n\n'));
    }
    async function copy() {
        try {
            await navigator.clipboard.writeText(draft);
            setCopied('Copied. Paste the text in your email.');
        } catch { setCopied('Select the text above and copy it manually.'); }
    }
    return <section className="sc-voices landing-container sc-section" id="reviews" aria-labelledby="reviews-title">
        <div className="sc-intro">
            <div><small>Customer reviews</small><h2 id="reviews-title">How does Syncora fit your day?</h2></div>
            <button className="sc-feedback-btn" type="button" onClick={() => open('review')}><MessageCircle size={17}/> Write a review</button>
        </div>
        {publishedReviews.length > 0 && <div className="sc-voice-grid">{publishedReviews.map(review =>
            <figure key={review.id}>
                <small>{review.rating} / 5</small>
                <blockquote>“{review.quote}”</blockquote>
                <figcaption>{review.byline || 'Anonymous'}</figcaption>
            </figure>)}</div>}
        <div className="sc-voice-grid">
            {publishedStories.length ? publishedStories.map(entry =>
                <article key={entry.id}><small>Customer story · {entry.byline || 'Anonymous'}</small><h3>{entry.title}</h3>
                    <p>{entry.before}</p><p>{entry.workflow}</p><p className="sc-outcome">{entry.result}</p>
                </article>) : workflows.map(entry =>
                <article key={entry.link}><small>{entry.label} · Workflow guide</small><h3>{entry.title}</h3>
                    <p>{entry.text}</p><p className="sc-outcome">{entry.result}</p>
                    <a href={entry.link}>{entry.action} <ArrowRight size={16}/></a>
                </article>)}
        </div>
        <div className="sc-story-invite">
            <div><h3>Share your business story</h3><p>What did you do before Syncora? Tell us what changed and what could work better.</p></div>
            <button type="button" className="sc-feedback-btn" onClick={() => open('story')}><BookOpen size={17}/> Share your story</button>
        </div>
        <dialog ref={dialog} className="sc-voice-dialog" aria-labelledby="sc-dialog-title" onClose={()=>{setDraft('');setCopied('')}}>
            <div className="sc-voice-head"><h3 id="sc-dialog-title">{story ? 'Share your story' : 'Write a review'}</h3>
                <button type="button" aria-label="Close" onClick={()=>dialog.current?.close()}><X size={22}/></button></div>
            <form key={kind} onSubmit={prepare} hidden={!!draft}>
                <p>Write in English or Hindi. Leave out customer names, invoice numbers and financial details.</p>
                {story ? <label>What took time or caused trouble before?<textarea name="before" required maxLength={140} rows={2}/></label>
                    : <label>Your rating<select name="rating" required defaultValue=""><option disabled value="">Choose a rating</option>
                        {[1,2,3,4,5].map(n=><option key={n} value={n}>{n} / 5</option>)}</select></label>}
                <label>{story ? 'How did you use Syncora?' : 'What worked well or needs improvement?'}
                    <textarea name="experience" required maxLength={300} rows={3}/></label>
                {story && <label>What changed for your business?<textarea name="result" required maxLength={140} rows={2}/></label>}
                <label>Public name or business (optional)<input name="name" type="text" maxLength={64} placeholder="Anonymous"/></label>
                <label className="sc-voice-consent"><input type="checkbox" name="permission"/>Syncora may publish my words and the name above on its website.</label>
                <p>Unchecked feedback stays private. You’ll review your email before sending.</p>
                <button type="submit" className="sc-feedback-btn">Review my email <ArrowRight size={16}/></button>
            </form>
            {draft && <div>
                <p>To {APP_INFO.supportEmail}</p>
                <pre>{draft}</pre>
                <p>Send from your email app. Nothing has been sent yet.</p>
                <div className="sc-voice-actions">
                    <a className="sc-feedback-btn" href={'mailto:'+APP_INFO.supportEmail+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(draft)}>Open email app</a>
                    <button type="button" onClick={copy}>Copy text</button>
                    <button type="button" onClick={()=>{setDraft('');setCopied('')}}>Edit</button>
                </div>
                <p role="status">{copied}</p>
            </div>}
        </dialog>
    </section>;
}
