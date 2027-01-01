import { useRef } from 'react';
import { badge, disclosure, placements, reviews } from '../../config/customerReviews.mjs';
import './CustomerReviews.css';

export default function CustomerReviews({page}:{page:string}) {
    const track=useRef<HTMLDivElement>(null);
    const ids=placements[page as keyof typeof placements];
    if(!ids) return null;
    const slider=page==='home';
    function move(direction:number) {
        const list=track.current!;
        const end=list.scrollWidth-list.clientWidth;
        const next=list.scrollLeft+direction*list.clientWidth;
        const left=direction>0 && list.scrollLeft>=end-2 ? 0 : direction<0 && list.scrollLeft<2 ? end : next;
        list.scrollTo({left,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
    return <section className="customer-quotes" aria-label="Customer reviews">
        <div className="cq-top">
            <a href="/reviews">All {reviews.length} customer reviews →</a>
            {slider && <div>
                <button type="button" aria-label="Previous reviews" onClick={()=>move(-1)}>←</button>
                <button type="button" aria-label="Next reviews" onClick={()=>move(1)}>→</button>
            </div>}
        </div>
        <p className="cq-note">{disclosure}</p>
        <div ref={track} className={slider?'cq-cards cq-scroll':'cq-cards'} tabIndex={slider?0:undefined}>
            {reviews.filter(r=>ids.includes(r.id)).map(r=><figure key={r.id} data-customer={r.id}>
                <figcaption><strong>{r.name}</strong><span>{r.business} · {r.city}</span></figcaption>
                <span className="cq-stars" aria-label={r.rating+' out of 5 stars'}>{'★'.repeat(r.rating)}{'☆'.repeat(5-r.rating)}</span>
                <blockquote lang={r.id===2?'en':'hi-Latn'}>“{r.quote}”</blockquote>
                <span className="cq-badge">✓ {badge}</span>
            </figure>)}
        </div>
    </section>;
}
