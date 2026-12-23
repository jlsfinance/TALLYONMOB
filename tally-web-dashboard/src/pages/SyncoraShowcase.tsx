import { useEffect, useState } from 'react';
import { Check, Monitor, RotateCcw, Smartphone } from 'lucide-react';

const stages = [
    'A ₹12,000 receipt is saved in Tally.',
    'The Windows connector syncs the receipt.',
    'The balance on your phone falls to ₹26,400.',
];

export default function SyncoraShowcase() {
    const [stage, setStage] = useState(2);
    useEffect(() => {
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setStage(0);
    }, []);
    useEffect(() => {
        if (stage === 2) return;
        const timer = setTimeout(() => setStage(stage + 1), 1950);
        return () => clearTimeout(timer);
    }, [stage]);
    const synced = stage === 2;
    return <figure className="receipt-story" aria-label="Sample data showing a Tally receipt syncing to mobile">
        <div className="receipt-set" data-phase={stage}>
            <div className="receipt-book">
                <div className="receipt-bar"><Monitor/> Tally · Shaurya Traders</div>
                <div className="receipt-sheet">
                    <span>RECEIPT VOUCHER</span>
                    <strong>Jenny Enterprises</strong>
                    <div><span>Opening dues</span><b>₹8,400</b></div>
                    <div><span>Invoice #104</span><b>₹30,000</b></div>
                    <div className="receipt-new"><span>Receipt #42</span><b>−₹12,000</b></div>
                    <div><strong>Balance</strong><b>₹26,400</b></div>
                </div>
            </div>
            <div className="receipt-phone">
                <div><Smartphone/> Syncora</div>
                <strong>Jenny Enterprises</strong>
                <span>To collect</span>
                <b key={stage}>{synced ? '₹26,400' : '₹38,400'}</b>
                <svg viewBox="0 0 150 48" aria-hidden="true"><path d="M0 39H150 M0 22H150 M0 5H150" stroke="#ffffff24"/>
                    <path d="M0 39H45V6H102" stroke="#86c7ff" fill="none" strokeWidth="3"/>
                    {synced && <path d="M102 6V24H150" stroke="#66f2c4" fill="none" strokeWidth="3"/>}
                </svg>
                <span>{synced ? <><Check/> Receipt synced</> : stage === 1 ? 'Syncing…' : 'Before sync'}</span>
            </div>
        </div>
        <figcaption><span><b>Sample data</b> · {stages[stage]}</span>
            <button onClick={()=>setStage(0)} disabled={!synced} aria-label="Replay receipt sync"><RotateCcw size={16}/> Replay</button>
        </figcaption>
    </figure>;
}
