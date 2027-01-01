import {reviews as customers, badge, disclosure} from '../src/config/customerReviews.mjs'
import reviews from '../src/config/reviews.json' with {type:'json'}
import {escapeHtml as esc} from './seo-content.mjs'

export function reviewsContent() {
    const topics = [...new Set(reviews.map(r => r.label))]
    return `<section id="customers">
    <h2>${customers.length} customer reviews</h2><p>${esc(disclosure)}</p>
    <p><a href="/#reviews">Write a review</a> · <a href="#find-review">Browse editorial guides</a> · <a href="/for-salesmen">Field sales guide</a></p>
    <div class="grid review-grid">${customers.map(r=>`
      <article class="box" data-customer="${r.id}" id="customer-${r.id}">
        <h3>${esc(r.name)}</h3><p>${esc(r.business)} · ${esc(r.city)}</p>
        <span style="color:#a55e00" aria-label="${r.rating} out of 5 stars">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span>
        <p lang="${r.id===2?'en':'hi-Latn'}">“${esc(r.quote)}”</p>
        <span style="display:inline-block;font-size:13px;color:#075745;background:#e0f6ed;border-radius:12px;padding:5px 10px">✓ ${esc(badge)}</span>
      </article>`).join('')}</div></section>
    <h2>Editorial walkthroughs</h2><p>Editorial reviews by OpenAI Codex for Syncora, based on the product code, guides and selected browser checks. These are not customer testimonials. <a href="/#reviews">Share your experience →</a></p>
    <div class="box" id="find-review">
        <div class="fields">
            <label>Search reviews<input id="review-query" type="search" placeholder="Try GST, WhatsApp or बकाया"></label>
            <label>Topic<select id="review-topic"><option value="">All topics</option>${topics.map(label=>'<option>'+esc(label)+'</option>').join('')}</select></label>
        </div>
        <div class="actions"><strong role="status" id="review-count">${reviews.length} reviews</strong><button type="button" id="review-clear">Clear filters</button></div>
    </div>
    <div class="grid review-grid">${reviews.map(({label,title,text,link},i)=>`
        <article class="box" data-review="${esc(label)}" id="review-${i+1}">
            <small>${String(i+1).padStart(2,'0')} · ${esc(label)}</small>
            <div lang="${/[\u0900-\u097F]/.test(title)?'hi':'en'}"><h2>${esc(title)}</h2><p>${esc(text)}</p></div>
            <a href="${esc(link)}">${link.startsWith('/tools/')?'Try the tool':link==='/live-demo'?'Explore the app':'Learn more'} →</a>
        </article>`).join('')}</div><p><a href="#find-review">Back to filters ↑</a></p>`
}
