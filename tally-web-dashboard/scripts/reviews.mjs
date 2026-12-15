import reviews from '../src/config/reviews.json' with {type:'json'}
import {escapeHtml as esc} from './seo-content.mjs'

export function reviewsContent() {
    const topics = [...new Set(reviews.map(r => r.label))]
    return `<p>Editorial reviews by OpenAI Codex for Syncora, based on the product code, guides and selected browser checks. These are not customer testimonials. <a href="/#reviews">Share your experience →</a></p>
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
