import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Mail, RefreshCw } from 'lucide-react';
import whatsapp from './whatsapp.svg'; // WhatsApp glyph from Simple Icons 14.15.0
import './InteractiveLogin.css';

type Props = {
    last: string | null;
    loading: boolean;
    busy: string;
    message: string;
    expanded: boolean;
    toggleEmail: () => void;
    pending: boolean;
    form: ReactNode;
    challenge: {url: string} | null;
    wait: number;
    check: () => void;
    checking: boolean;
    progress: string;
    start: () => void;
    cancel: () => void;
};

const recentLogin = () => {
    try {
        const age = Date.now() - Number(localStorage.getItem('syncora.lastLoginAt'));
        return age >= 0 && age < 30 * 86400000;
    } catch { return false; }
};

// Design coordinates on a 420 x 270 canvas. The inset light moves with each orb.
const bubbles = [
    ['Tally', 204, 124, 96, 25, '#63f6ce','#0ba783','#015058'],
    ['₹', 78, 94, 76, 39, '#ffb3bb','#df4775','#781448'],
    ['GST', 301, 58, 67, 18, '#ffe29b','#e78d18','#8d3b0c'],
    ['Ledger', 117, 209, 74, 15, '#cfb5ff','#8857ed','#44238f'],
    ['Day Book', 318, 181, 86, 16, '#97caff','#367ae9','#173790'],
    ['Stock', 167, 34, 53, 12, '#9af2ff','#0ba9ca','#045978'],
    ['CA', 225, 228, 49, 15, '#ffae93','#e6464c','#941f41'],
    ['Bill', 373, 104, 45, 12, '#cdf991','#63ae31','#17683d'],
] as const;

function Wordmark() {
    return <span className="il-word">Syncora<span>.</span></span>;
}

const Cluster = memo(function Cluster() {
    return <div className="il-sky" aria-hidden="true">
        <div className="il-map">
            <svg viewBox="0 0 420 270" fill="none">
                <g stroke="white" strokeOpacity=".13" strokeWidth=".8">
                    <ellipse cx="210" cy="135" rx="210" ry="86" transform="rotate(-19 210 135)" />
                    <ellipse cx="210" cy="135" rx="169" ry="86" transform="rotate(31 210 135)" />
                </g>
                {[[52,171],[252,47],[363,225],[99,27],[272,211],[35,129],[351,41],[182,190]].map(([x,y],i)=>
                    <path key={x} transform={`translate(${x},${y}) scale(${i%3===0?1:.55})`}
                        d="M0-7Q.7-.8 6 0Q.7.8 0 7Q-.7.8-6 0Q-.7-.8 0-7" fill="white" opacity={i%2?.55:.85}/>)}
            </svg>
            {bubbles.map(([word,x,y,size,font,light,mid,dark],i)=>
                <div className="il-rise" key={word} style={{
                    left:(x-size/2)/4.2+'%',top:(y-size/2)/2.7+'%',width:size/4.2+'%',
                    '--delay':i*93+'ms','--period':(4.6+(i*7%17)/10)+'s',
                    '--lift':(i%2?1:-1)*(6+i%6)+'px','--font':font/4.2+'cqw',
                    '--lit':light,'--base':mid,'--deep':dark,
                } as CSSProperties}>
                    <span className="il-orb">{word}</span>
                </div>)}
        </div>
    </div>;
});

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const spring = 'cubic-bezier(.22,1.12,.36,1)';

export default function InteractiveLogin(props: Props) {
    const {last,expanded,toggleEmail,loading,pending,challenge,wait,message,busy} = props;
    const [open, setOpen] = useState(recentLogin);
    const [notice, setNotice] = useState('');
    const [slow, setSlow] = useState(false);
    const root = useRef<HTMLElement>(null);
    const title = useRef<HTMLHeadingElement>(null);
    const touch = useRef<{x:number;y:number} | null>(null);
    const oldPositions = useRef<number[]>([]);
    const compact = expanded || pending || !!challenge;

    useLayoutEffect(() => {
        document.documentElement.classList.remove('il-boot');
        const page = root.current!;
        const viewport = window.visualViewport;
        function resize() {
            const height = viewport?.height || innerHeight;
            page.style.height = height+'px';
            page.style.top = (viewport?.offsetTop || 0)+'px';
            page.dataset.keyboard = String(height < 510 && page.contains(document.activeElement));
            if (document.activeElement instanceof HTMLInputElement && page.contains(document.activeElement)) {
                const active = document.activeElement;
                const legal = page.querySelector('footer');
                if (legal && legal.getBoundingClientRect().bottom - active.getBoundingClientRect().top <= height-10)
                    page.scrollTo({top:page.scrollHeight,behavior:reduce()?'instant':'smooth'});
                else active.scrollIntoView({block:'center',behavior:reduce()?'instant':'smooth'});
            }
        }
        resize();
        viewport?.addEventListener('resize',resize);
        window.addEventListener('resize',resize);
        return () => {
            viewport?.removeEventListener('resize',resize);
            window.removeEventListener('resize',resize);
        };
    }, []);

    useEffect(() => {
        if (open) title.current?.focus({preventScroll:true});
    },[open]);

    useEffect(() => {
        if (!loading) { setSlow(false); return; }
        const timer = setTimeout(()=>setSlow(true),25000);
        return ()=>clearTimeout(timer);
    },[loading]);

    // Measure once, then animate only compositor transforms as the form opens.
    useLayoutEffect(() => {
        if (!oldPositions.current.length) return;
        root.current?.querySelectorAll<HTMLElement>('[data-move]').forEach((el,i)=>{
            const from = oldPositions.current[i] - el.getBoundingClientRect().top;
            if (Number.isFinite(from) && !reduce()) el.animate(
                [{transform:'translateY('+from+'px)'},{transform:'translateY(0)'}],
                {duration:490,easing:spring});
        });
        oldPositions.current = [];
    },[expanded]);

    const online = () => {
        setNotice(navigator.onLine ? '' : 'Internet nahi hai. Connect karke phir koshish karein.');
        return navigator.onLine;
    };
    const start = () => { if (online()) props.start(); };
    const toggle = () => {
        oldPositions.current = Array.from(root.current!.querySelectorAll('[data-move]'), el=>el.getBoundingClientRect().top);
        setNotice('');
        toggleEmail();
    };

    return <main className="il" ref={root} data-compact={compact}>
        {!open ? <button type="button" className="il-welcome"
            onPointerDown={e=>{touch.current=e.isPrimary?{x:e.clientX,y:e.clientY}:null;}}
            onPointerMove={e=>{const p=touch.current;if(p && Math.hypot(p.x-e.clientX,p.y-e.clientY)>9) touch.current=null;}}
            onPointerCancel={()=>{touch.current=null;}}
            onClick={e=>{if(e.detail===0 || touch.current) setOpen(true);}}>
            <span className="il-orbits" aria-hidden="true"><i/><i/><i/></span>
            <span className="il-brand"><Wordmark/><span>Tally, ab aapke phone par.</span></span>
            <span className="il-begin"><span>Tap karke shuru karein <ArrowRight size={19} aria-hidden/></span>90 din free trial.</span>
        </button> :
        <div className="il-stack">
            <div className="il-top" aria-hidden="true"><Wordmark/></div>
            {!compact && <Cluster/>}
            <div className="il-content">
                <div className="il-heading" data-move>
                    <h1 ref={title} tabIndex={-1}>Welcome back</h1>
                    <p>Ek tap me login karein — aapka Tally aapka intezaar kar raha hai.</p>
                </div>
                {!compact && <div className="il-chips" aria-hidden="true">
                    {['Outstanding','Stock','Day Book','Ledger'].map(x=><span key={x}>{x}</span>)}
                </div>}
                <div className="il-methods" data-move>
                    {!pending && !challenge && <>
                        <button type="button" className="il-hero" onClick={start} disabled={loading}>
                            <img src={whatsapp} alt="" width="26" height="26"/>
                            <span>{loading && busy==='whatsapp'?'WhatsApp khul raha hai…':'WhatsApp se login karein'}</span>
                            <small aria-hidden="true">SABSE TEZ</small>
                        </button>
                        <button type="button" className="il-email" aria-expanded={expanded} aria-controls="il-fields"
                            onClick={toggle} disabled={loading}>
                            <Mail size={21} aria-hidden/><span>Email se login karein</span>
                            {last==='email' && <small>Last used</small>}
                            <ChevronDown size={18} aria-hidden/>
                        </button>
                    </>}
                    {challenge && <div className="il-wait">
                        <p role="status">{wait>0?'WhatsApp verification':'Samay khatam ho gaya. Dobara koshish karein.'}</p>
                        {wait>0 ? <>
                            <strong>{Math.floor(wait/60)}:{String(wait%60).padStart(2,'0')}</strong>
                            <p role="status">{props.progress}</p>
                            <button className="il-hero" disabled={loading || props.checking} onClick={props.check}>
                                {loading || props.checking ? 'Check kar rahe hain…' : 'Message bhej diya · Check karein'}
                            </button>
                            <a className="il-email" href={challenge.url} target="_blank" rel="noreferrer">WhatsApp phir kholein</a>
                            <p>WhatsApp nahi khula? App install karke phir koshish karein.</p>
                        </> : <button className="il-hero" disabled={loading} onClick={start}>Dobara koshish karein</button>}
                        <button disabled={loading} onClick={()=>{props.cancel();setNotice('Login rok diya. Jab taiyaar hon, dobara shuru karein.');}}>Wapas jaayein</button>
                    </div>}
                </div>
                <span className="il-sr" role="status">{expanded?'Email login form khul gaya hai.':''}</span>
                <div id="il-fields" onSubmitCapture={e=>{if(!online()){e.preventDefault();e.stopPropagation();}}}
                    onClickCapture={e=>{
                        if ((e.target as Element).closest('[data-network]') && !online()) e.stopPropagation();
                    }}>
                    {expanded && props.form}
                </div>
                {(notice || message) && <p className="il-message" role="alert">{notice||message}</p>}
                {slow && <button className="il-reload" onClick={()=>location.reload()}><RefreshCw size={17}/> Der ho rahi hai. Phir koshish karein</button>}
                <footer>
                    <p>Jaari rakhne par aap hamari <a href="/terms">Terms</a> aur <a href="/privacy">Privacy Policy</a> se sahmat hote hain.</p>
                    {(expanded || message) && <a className="il-help" href="mailto:support@tallyonmob.com">Login mein madad chahiye?</a>}
                </footer>
            </div>
        </div>}
    </main>;
}
