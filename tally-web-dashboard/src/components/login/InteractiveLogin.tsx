import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Mail, RefreshCw } from 'lucide-react';
import whatsapp from './whatsapp.svg'; // WhatsApp glyph from Simple Icons 14.15.0
import WhatsAppLogin from '../WhatsAppLogin';
import './InteractiveLogin.css';

type Props = {
    last: string | null;
    loading: boolean;
    busy: string;
    message: string;
    expanded: boolean;
    toggleEmail: () => void;
    pending: boolean;
    recovering?: boolean;
    form: ReactNode;
    challenge: {url: string} | null;
    wait: number;
    check: () => void;
    checking: boolean;
    progress: string;
    start: () => void;
    cancel: () => void;
};

function LedgerArt() {
    return <svg className="il-art" viewBox="0 0 340 208" fill="none" aria-hidden="true">
        <defs>
            <linearGradient id="il-paper" x2="1" y2="1">
                <stop stopColor="#355983"/><stop offset="1" stopColor="#112747"/>
            </linearGradient>
            <linearGradient id="il-area" x2="0" y2="1">
                <stop stopColor="#52edcb" stopOpacity=".52"/><stop offset="1" stopColor="#52edcb" stopOpacity="0"/>
            </linearGradient>
            <linearGradient id="il-coin" x2=".7" y2="1">
                <stop stopColor="#fff3ba"/><stop offset="1" stopColor="#ffb141"/>
            </linearGradient>
        </defs>
        <g stroke="#abdbff" strokeOpacity=".18">
            <ellipse cx="170" cy="104" rx="165" ry="65" transform="rotate(-15 170 104)"/>
            <circle cx="170" cy="104" r="98" strokeDasharray="3 7"/>
        </g>
        <g transform="rotate(9 170 104)">
            <rect x="81" y="32" width="188" height="135" rx="20" fill="#148e91" stroke="#54e4cc"/>
        </g>
        <g transform="rotate(-6 170 104)">
            <rect x="64" y="38" width="201" height="136" rx="19" fill="url(#il-paper)" stroke="#9cc4e9"/>
            <path d="M85 60h35" stroke="#81f3df" strokeWidth="6" strokeLinecap="round"/>
            <path d="M85 72h67" stroke="#8eafce" strokeWidth="4" strokeLinecap="round"/>
            <path d="M85 96h158M85 123h158M85 150h158" stroke="#a4d7ff" opacity=".2" strokeDasharray="4 4"/>
            <path d="M85 138l33-25 25 10 38-31 22 9 37-30v81H85Z" fill="url(#il-area)"/>
            <path className="il-trend" pathLength="1" d="M85 138l33-25 25 10 38-31 22 9 37-30" stroke="#64ffe0" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/>
            <circle cx="240" cy="71" r="6" fill="#62ffde" stroke="#dbfff9" strokeWidth="2"/>
        </g>
        <g transform="translate(257 143) rotate(10)">
            <circle cy="4" r="34" fill="#c67927"/>
            <circle r="34" fill="url(#il-coin)" stroke="#fff0b6" strokeWidth="2"/>
            <circle r="27" stroke="#d68d25"/>
            <path d="M-9-13H10M-9-6H10M-5-13C9-13 9 1-6 1H-9L5 15" stroke="#92500e" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"/>
        </g>
        <path d="M42 62q0 11-11 11 11 0 11 11 0-11 11-11-11 0-11-11M290 39q0 8-8 8 8 0 8 8 0-8 8-8-8 0-8-8" fill="#87f7e2"/>
        <circle cx="48" cy="156" r="3" fill="#ffd58c"/>
    </svg>;
}

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export default function InteractiveLogin(props: Props) {
    const {last,expanded,toggleEmail,loading,pending,challenge,wait,message,busy} = props;
    const [notice, setNotice] = useState('');
    const [waBusy, setWaBusy] = useState(false);
    const [slow, setSlow] = useState(false);
    const root = useRef<HTMLElement>(null);
    const compact = expanded || pending || !!challenge;

    useLayoutEffect(() => {
        document.documentElement.classList.remove('il-boot');
        const page = root.current!;
        const viewport = window.visualViewport;
        function resize() {
            const height = viewport?.height || innerHeight;
            page.style.height = height+'px';
            page.style.top = (viewport?.offsetTop || 0)+'px';
            page.dataset.keyboard = String(height < 510 && document.activeElement instanceof HTMLInputElement && page.contains(document.activeElement));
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
        if (!loading) { setSlow(false); return; }
        const timer = setTimeout(()=>setSlow(true),25000);
        return ()=>clearTimeout(timer);
    },[loading]);

    const online = () => {
        setNotice(navigator.onLine ? '' : 'You are offline. Reconnect and try again.');
        return navigator.onLine;
    };
    const start = () => { if (online()) props.start(); };
    const toggle = () => {
        setNotice('');
        toggleEmail();
    };

    return <main className="il" ref={root} data-compact={compact}>
        <div className="il-stack">
            <div className="il-intro">
                <div className="il-word"><img src="/syncora-mark.svg" width="36" height="36" alt=""/>Syncora<span>.</span></div>

                <LedgerArt/>
                <p>Your Tally accounts, on your phone.</p>
            </div>
            <div className="il-content">
                <div className="il-heading">
                    <h1>{props.recovering ? 'Reset password' : pending ? 'Enter your code' : challenge ? 'Verify on WhatsApp' : expanded ? 'Sign in with email' : 'Sign in to Syncora'}</h1>
                    {!compact && <p>New accounts include a 90-day free trial.</p>}
                </div>
                <div className="il-methods">
                    {!pending && !challenge && <>
                        <div hidden={expanded}><WhatsAppLogin onBusy={setWaBusy}/></div>
                        {/* Purana text wala WhatsApp login hide hai (hataya nahi):
                            ab sirf OTP wala WhatsApp login dikhega. Wapas chahiye
                            to false ko true kar dein. */}
                        {false && <button type="button" className="il-hero" onClick={start} disabled={loading}>
                            <img src={whatsapp} alt="" width="26" height="26"/>
                            <span>{loading && busy==='whatsapp'?'Opening WhatsApp…':'Continue with WhatsApp'}</span>
                            <ArrowRight size={19} aria-hidden/>
                        </button>}
                        <button type="button" className="il-email il-switch" aria-expanded={expanded} aria-controls="il-fields"
                            onClick={toggle} disabled={loading || waBusy}>
                            {expanded ? <img src={whatsapp} width="18" height="18" alt=""/> : <Mail size={18} aria-hidden/>}
                            <span>{expanded ? 'Use WhatsApp instead' : 'Continue with email'}</span>
                            {!expanded && last==='email' && <small>Last used</small>}
                            <ChevronDown size={18} aria-hidden/>
                        </button>
                    </>}
                    {challenge && <div className="il-wait">
                        <p role="status">{wait>0?'Automatic verification':'This request expired. Please try again.'}</p>
                        {wait>0 ? <>
                            <strong>{Math.floor(wait/60)}:{String(wait%60).padStart(2,'0')}</strong>
                            <p role="status">{props.progress}</p>
                            <button className="il-email" disabled={loading || props.checking} onClick={props.check}>
                                {loading || props.checking ? 'Checking…' : 'Check manually'}
                            </button>
                            {challenge.url && <a className="il-email" href={challenge.url} target="_blank" rel="noreferrer">Reopen WhatsApp</a>}
                        </> : <button className="il-hero" disabled={loading} onClick={start}>Try again</button>}
                        <button disabled={loading} onClick={()=>{props.cancel();setNotice('Sign-in cancelled. You can try again anytime.');}}>Go back</button>
                    </div>}
                </div>
                <span className="il-sr" role="status">{expanded?'Email sign-in form opened.':''}</span>
                <div id="il-fields" onSubmitCapture={e=>{if(!online()){e.preventDefault();e.stopPropagation();}}}
                    onClickCapture={e=>{
                        if ((e.target as Element).closest('[data-network]') && !online()) e.stopPropagation();
                    }}>
                    {expanded && props.form}
                </div>
                {(notice || message) && <p className="il-message" role="alert">{notice||message}</p>}
                {slow && <button className="il-reload" onClick={()=>location.reload()}><RefreshCw size={17}/> Taking too long? Reload</button>}
                {!compact && <p className="il-trial">Already signed up by email? Continue with email to access your account.</p>}
                <footer>
                    <p>By continuing, you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
                    {(expanded || message) && <a className="il-help" href="mailto:support@tallyonmob.com">Need help signing in?</a>}
                </footer>
            </div>
        </div>
    </main>;
}
