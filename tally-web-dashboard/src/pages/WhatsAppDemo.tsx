import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, FileText, MessageCircle, Pause, Play, Monitor, Smartphone, X } from 'lucide-react';

const steps = [
    ['Sync new vouchers', 'Choose which voucher types to send in the Windows connector. Syncora matches each party with its saved mobile number.'],
    ['Send the PDF on WhatsApp', 'Each party gets its own PDF with the voucher number, date and amount in a Hindi message.'],
    ['See who needs a follow-up', 'You get a list of sent and unsent vouchers. Only unsent PDFs come back to you, including those with missing numbers.'],
];
const vouchers = [
    ['Sharma Store', 'Sales #101', '₹12,450'],
    ['Gupta Agency', 'Receipt #42', '₹8,000'],
    ['Verma Traders', 'Payment #18', '₹2,500'],
    ['Jain Brothers', 'Credit Note #7', '₹650'],
];
const duration = 7500;

export default function WhatsAppDemo() {
    const root = useRef<HTMLElement>(null);
    const [step, setStep] = useState(0);
    const [play, setPlay] = useState(false);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        setPlay(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting),
            {rootMargin: '-10% 0px', threshold: 0.15});
        observer.observe(root.current!);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        if (!play || !visible) return;
        const id = window.setTimeout(() => setStep((step + 1) % steps.length), duration);
        return () => window.clearTimeout(id);
    }, [play, visible, step]);

    return <section id="whatsapp" ref={root} className="landing-container sc-section wa-demo" aria-labelledby="wa-title">
        <div className="sc-intro"><div><small>Tally to WhatsApp</small>
            <h2 id="wa-title">Send bills automatically.<br/>Spot unsent vouchers.</h2></div>
            <a href="/guides/tally-whatsapp-automation">Set up Tally to WhatsApp <ArrowRight size={17}/></a></div>
        <div className="wa-grid">
            <div className="wa-steps">{steps.map(([title, description], i) =>
                <button key={title} aria-pressed={i===step} onClick={() => {setStep(i); setPlay(false);}}>
                    <b>0{i+1}</b><span><strong>{title}</strong><span>{description}</span></span>
                </button>)}</div>
            <div className="wa-stage" data-moving={play && visible}>
                <div className="wa-controls"><span><i/> Sample {step+1} / 3</span>
                    <button onClick={() => setPlay(!play)} aria-label={play ? 'Pause WhatsApp demo' : 'Play WhatsApp demo'}>
                        {play ? <Pause size={16}/> : <Play size={16}/>}</button></div>
                <div className="wa-route" aria-hidden="true" key={'route'+step}>
                    <Monitor/><span><FileText/></span>{step===2 ? <Smartphone/> : <MessageCircle/>}
                </div>
                <div className="wa-scene" key={step}>
                    <div className="wa-head">{step===0 ? <FileText/> : <MessageCircle/>}
                        {['Tally · New vouchers','Party chat · Sharma Store','Your WhatsApp · Sync summary'][step]}</div>
                    {step===1 ? <div className="wa-bubble" lang="hi">
                        <div className="wa-doc"><FileText size={28}/>Sales-101.pdf</div>
                        <strong>🙏 राम-राम / नमस्ते शर्मा स्टोर जी,</strong>
                        <div>श्री गणेश ट्रेडर्स की तरफ से आपका बिल (Sales) #101 तैयार है और हमने PDF साथ में भेज दी है।</div>
                        <b>तारीख  12-06-2026<br/>कुल रकम  ₹12,450.00</b>
                    </div> : <>
                        <div className="wa-count">{step===0 ? 'Shri Ganesh Traders · 4 vouchers' : '4 vouchers  ·  3 sent  ·  1 unsent'}</div>
                        {vouchers.map(([name, type, amount], i) =>
                            <div className="wa-line" key={name} style={{animationDelay: (i*220+160)+'ms'}}>
                                {step===2 && (i===2 ? <X aria-label="Unsent" color="#b83125"/> : <Check aria-label="Sent" color="#08745b"/>)}
                                <span>{name}<em>{type}</em></span>
                                {step===0 ? <b>{amount}</b> : i===2 && <b className="wa-error">No number</b>}
                            </div>)}
                    </>}
                </div>
                <div className="wa-progress" key={step + String(visible && play)} style={{animationDuration:duration+'ms'}}/>
                <div className="wa-footer" key={'foot'+step}>{step===0 ? 'Preparing 4 PDFs…' : step===1 ? 'Example message excerpt' : 'Owner copy · Payment #18.pdf'}</div>
            </div>
        </div>
        <p className="wa-caption">{steps[step][1]}</p>
        <p className="wa-note">“Sent” means WhatsApp accepted the message. It doesn’t confirm delivery or a read receipt.</p>
    </section>;
}
