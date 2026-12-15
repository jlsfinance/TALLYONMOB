import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import './SyncPath.css';

/** Decorative illustration. The adjacent ordered list contains the setup instructions. */
export default function SyncPath() {
    const art = useRef<SVGSVGElement>(null);
    const [visible, setVisible] = useState(false);
    const [paused, setPaused] = useState(false);
    useEffect(() => {
        if (!art.current || !('IntersectionObserver' in window)) return;
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= .45), { threshold: .45 });
        observer.observe(art.current);
        return () => observer.disconnect();
    }, []);
    return <div className="sc-circuit" data-playing={visible && !paused}>
    <svg ref={art} className="sc-sync-art"  viewBox="0 0 460 204" fill="none" aria-hidden="true" focusable="false">
        <defs>
            <linearGradient id="sc-bezel" x2="0.9" y2="1">
                <stop stopColor="#c4deff"/><stop offset=".45" stopColor="#5077b4"/><stop offset="1" stopColor="#96c4ff"/>
            </linearGradient>
            <linearGradient id="sc-trace"><stop stopColor="#629aff"/><stop offset="1" stopColor="#58f4cf"/></linearGradient>
            <linearGradient id="sc-tile" x2="0.4" y2="1">
                <stop stopColor="#5498ff"/><stop offset="1" stopColor="#1941cb"/>
            </linearGradient>
            <path id="sc-feed" pathLength="100" d="M171 108H192C220 108 214 76 240 76"/>
            <path id="sc-output" pathLength="100" d="M290 76C321 76 312 115 346 115H363"/>
            <linearGradient id="sc-energy" x2="0" y2="1">
                <stop stopColor="#5cfcff"/><stop offset="1" stopColor="#0074ef"/>
            </linearGradient>
            <path id="sc-channel"  d="M171 108H192C220 108 214 76 238 76H290C321 76 312 115 346 115H363"/>
        </defs>
        <g className="sc-pc">
            <path d="M75 144h30l4 20H71z" fill="url(#sc-bezel)"/>
            <rect x="54" y="163" width="72" height="5" rx="2.5" fill="#9dbce4"/>
            <rect x="5" y="37" width="170" height="111" rx="10" fill="#0b1633" stroke="url(#sc-bezel)" strokeWidth="3"/>
            <rect x="11" y="43" width="158" height="91" rx="5" fill="#dceaff"/>
            <path d="M11 48Q11 43 16 43H164Q169 43 169 48V58H11Z" fill="#2854b4"/>
            {[18,24,30].map(cx => <circle key={cx} cx={cx} cy="50" r="1.7" fill="#c6e3ff"/>)}
            <rect x="17" y="64" width="32" height="64" rx="3" fill="#adc7eb"/>
            {[0,1,2,3,4].map(n => <path key={n} d={'M23 '+(72+10*n)+'h20'} stroke="#618ed2" strokeWidth="3" strokeLinecap="round"/>)}
            <rect x="55" y="64" width="108" height="64" rx="4" fill="#fff"/>
            {[14,22,17,30,27,39,45].map((h,i)=><rect key={i} x={65+13*i} y={119-h} width="8" height={h} rx="2" fill={i===6?'#0aba9a':'#467bfa'}/>)}
        </g>
        <use href="#sc-channel" stroke="#749fdb" strokeOpacity=".52" strokeDasharray="3 5" strokeWidth="2"/>
        <use href="#sc-channel" stroke="url(#sc-trace)" strokeOpacity=".55" strokeWidth="2"/>
        <g strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <use className="sc-spark-in" href="#sc-feed" stroke="#bdfaff"/>
            <path className="sc-bolt" pathLength="100" d="M173 108l16 -5 -3 9 15 -9 -3 9 20 -26 -3 12 12 -22 13 0" stroke="#daffff" strokeWidth="2"/>
            <use className="sc-spark-out" href="#sc-output" stroke="#93ffdd"/>
        </g>
        <g className="sc-hub">
            <circle cx="265" cy="76" r="40" fill="#4186ff" fillOpacity=".12" stroke="#7dafff" strokeOpacity=".33"/>
            <rect x="240" y="51" width="50" height="50" rx="15" fill="url(#sc-tile)" stroke="#7abfff" strokeWidth="1.5"/>
            <circle className="sc-charge" cx="265" cy="76" r="34" pathLength="100" stroke="url(#sc-energy)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 265 76)"/>
            <circle className="sc-wave" cx="265" cy="76" r="37" stroke="#94fff0" strokeWidth="1.8" opacity="0"/>
            <path d="M249 76C249 66 258 66 265 76S281 86 281 76S272 66 265 76S249 86 249 76Z" stroke="#fff" strokeWidth="3.5"/>
        </g>
        <g className="sc-handset">
            <rect x="360" y="19" width="82" height="163" rx="17" fill="#0b1530" stroke="url(#sc-bezel)" strokeWidth="3"/>
            <rect x="365" y="24" width="72" height="153" rx="13" fill="#102545"/>
            <g className="sc-wake">
            <rect x="365"  y="24" width="72" height="153" rx="13" fill="#ebf3ff"/>
            <rect x="390" y="28" width="22" height="5" rx="2.5" fill="#0b1530"/>
            <rect x="370" y="43" width="62" height="53" rx="6" fill="#224dc2"/>
            <path className="sc-graph" pathLength="100" d="M377 84L387 71L396 76L410 60L416 65L426 52" stroke="#78ffdc" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
            {[108,124,140].map(y=><g key={y}><circle cx="376" cy={y} r="4" fill="#6c97ff"/><path d={'M386 '+y+'h19m10 0h11'} stroke="#aec6e8" strokeWidth="5" strokeLinecap="round"/></g>)}
            <path d="M390 170H412" stroke="#354761" strokeWidth="3" strokeLinecap="round"/>
            </g>
            <g className="sc-synced">
                <circle cx="431" cy="153" r="21" fill="#0b2042"/>
                <circle cx="431" cy="153" r="17" fill="#53edc6"/>
                <path d="M423 153L429 159L439 147" stroke="#083746" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
            </g>
        </g>
    </svg>
    {visible && <button type="button" className="sc-playback" aria-label={paused ? 'Play sync animation' : 'Pause sync animation'}
        onClick={() => setPaused(value => !value)}>{paused ? <Play size={14}/> : <Pause size={14}/>}</button>}
    </div>
}
