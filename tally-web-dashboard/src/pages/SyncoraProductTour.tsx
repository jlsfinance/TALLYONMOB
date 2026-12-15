import { useState, useEffect, useRef } from 'react';
import {ArrowUpRight, ArrowRight, Play} from 'lucide-react';
import {inquiryUrl, signupPath} from '../config/publicSales.mjs';
import {annualComparison} from '../config/annualComparison.mjs';
import {chapters, embedUrl, thumbnail, watchUrl} from '../config/productDemo.mjs';

export function ProductTour() {
    const theatre=useRef<HTMLDivElement>(null);
    const [selection, setSelection] = useState({start:null as number|null, count:0});
    const {start}=selection;
    const setStart=(seconds:number|null)=>{
        setSelection(previous=>({start:seconds,count:previous.count+1}));
        if (seconds===null || !theatre.current) return;
        const rect=theatre.current.getBoundingClientRect();
        if(rect.top<60 || rect.bottom>window.innerHeight) theatre.current.scrollIntoView({block:'center'});
    };
    const youtube = watchUrl + (start ? '&t='+start+'s' : '');
    const source = embedUrl+'?playsinline=1&autoplay=1&start='+start+(start===71?'&end=131':'');
    return <section id="tour" className="sc-tour" aria-labelledby="tour-title">
        <div className="landing-container">
            <div className="sc-tour-head">
                <div><small>Syncora · Hindi video tour</small><h2 id="tour-title">See Tally on your phone.</h2></div>
                <a href={youtube} target="_blank" rel="noopener noreferrer">Watch on YouTube <ArrowUpRight size={16}/></a>
            </div>
            <div className="sc-watch-grid">
                <div ref={theatre} className="sc-theatre">
                    <div className="sc-video">
                        {start===null ? <button type="button" data-tour="full" aria-label="Play full Hindi demo" onClick={()=>setStart(0)}>
                            <img src={thumbnail} width="480" height="360" loading="lazy" alt="" referrerPolicy="no-referrer"/>
                            <span><Play size={22} fill="currentColor"/>Play full demo · 9:08</span>
                        </button> : <iframe key={selection.count} title="Syncora full demo in Hindi" src={source}
                            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>}
                    </div>
                    <div className="sc-player-links">
                        <button type="button" data-tour="minute" onClick={()=>setStart(71)} aria-pressed={start===71}><Play size={15}/>60-sec preview · 1:11</button>
                        {start!==null && <button type="button" onClick={()=>setStart(null)}>Close player</button>}
                        <a href="/live-demo">Try it yourself <ArrowRight size={15}/></a>
                    </div>
                </div>
                <div className="sc-chapters" role="group" aria-label="Video chapters">
                    {chapters.map(([seconds,title])=>{
                        const t=Number(seconds);
                        return <button key={t} type="button" aria-pressed={start===t} data-tour="chapter" onClick={()=>setStart(t)}>
                            <span>{Math.floor(t/60)}:{String(t%60).padStart(2,'0')}</span>{title}
                        </button>
                    })}
                </div>
            </div>
        </div>
    </section>;
}

export function PlanComparison(){
    const [accounts,setAccounts]=useState(1);
    const {packs,annual,savings}=annualComparison(accounts);
    const money=(n:number)=>'₹'+n.toLocaleString('en-IN');
    return <section id="plans" className="sc-plans landing-container sc-section">
        <div><small>Plan calculator</small><h2>How much could you save?</h2><p>Compare twelve 30-day packs (360 days) with one annual plan (365 days). Prices exclude GST.</p>
            <label>Accounts <select value={accounts} onChange={e=>setAccounts(Number(e.target.value))}>{Array.from({length:20},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></label>
            <a href="/pricing">See all plans <ArrowRight size={16}/></a>
        </div>
        <div className="sc-quote" aria-live="polite">
            <div>12 packs at ₹159 each <strong>{money(packs)}</strong></div>
            <div>Annual at ₹999 per account <strong>{money(annual)}</strong></div>
            <div>You save <strong>{money(savings)}</strong></div>
            <a className="landing-button" href={signupPath}>Start 90-day trial <ArrowRight size={18}/></a>
        </div>
    </section>;
}
export function PartnerInvite(){
    return <section className="landing-container sc-partners" id="partners">
        <div><h2>Work with Syncora</h2><p>For CAs and Tally distributors helping clients get started. Request a walkthrough and discuss onboarding and support.</p></div>
        <div><a href="/partners">Referral portal <ArrowUpRight size={16}/></a>{['CA','distributor'].map(role=><a key={role} data-inquiry="partner" target="_blank" rel="noopener noreferrer" href={inquiryUrl('I am a '+role+'. Can we discuss a partner demo and client onboarding?')}>{role==='CA'?'CA':'Distributor'} enquiry <ArrowUpRight size={16}/></a>)}</div>
    </section>;
}
export function MobileActions(){
    const [show,setShow]=useState(false);
    useEffect(()=>{
        const hero=document.querySelector('.sc-hero');
        if(!hero || !('IntersectionObserver' in window)) return;
        const observer=new IntersectionObserver(([entry])=>setShow(entry.boundingClientRect.bottom<=0));
        observer.observe(hero);
        return ()=>observer.disconnect();
    },[]);
    return show ? <div className="sc-mobile-actions"><a href="/live-demo">Live demo</a><a href={signupPath}>Start free trial</a></div> : null;
}
