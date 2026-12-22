import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import styles from './TaxOneBanner.module.css';

const slides = [
    'Bill ki photo lo. AI se entry banao.',
    'Bank statement se vouchers banao.',
    'Sirf approved entries Tally mein bhejo.',
];

function Illustration({ index }: { index: number }) {
    return (
        <svg className={styles.art} viewBox="0 0 80 80" aria-hidden="true">
            <defs>
                <linearGradient id="taxone-paper" x2="0.65" y2="1">
                    <stop stopColor="white" />
                    <stop offset="1" stopColor="#e3e9fa" />
                </linearGradient>
                <linearGradient id="taxone-badge" x2=".5" y2="1">
                    <stop stopColor="#63efb0" />
                    <stop offset="1" stopColor="#0aa970" />
                </linearGradient>
            </defs>
            <g className={styles.float}>
                {index === 1 ? (
                    <g stroke="currentColor" strokeWidth="4" strokeLinecap="round">
                        <path d="M15 31L39 16 63 31Z" fill="currentColor" strokeLinejoin="round"/>
                        <path d="M22 39v15M33 39v15M44 39v15M55 39v15M16 61h45"/>
                    </g>
                ) : (
                    <g transform={index === 0 ? 'rotate(-10 40 40)' : 'rotate(6 40 40)'}>
                        <rect x="20" y="14" width="40" height="52" rx="7" fill="url(#taxone-paper)" />
                        <path d="M28 26h14m-14 9h24m-24 8h18m-18 9h10" stroke="currentColor" strokeLinecap="round" strokeWidth="3" />
                        {index === 0 && <path className={styles.scan} d="M16 40h48" stroke="#38ddff" strokeLinecap="round" strokeWidth="3" />}
                    </g>
                )}
            </g>
            <circle cx="57" cy="55" r="13" fill="url(#taxone-badge)" stroke="white" strokeWidth="1.5" />
            <path className={styles.tick} d="M51 55l4 4 8-9" stroke="white" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" fill="none" />
        </svg>
    );
}

export default function TaxOneBanner() {
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const start = useRef(0);
    const swiped = useRef(false);
    useEffect(() => {
        if (paused) return;
        const timer = window.setTimeout(() => setIndex((index + 1) % slides.length), 4200);
        return () => window.clearTimeout(timer);
    }, [index, paused]);

    return (
        <div className={styles.ad} data-paused={paused} data-slide={index}>
            <a
                className={styles.open}
                href="https://taxone.tallyonmob.com/"
                target="_blank"
                rel="noopener noreferrer"
                draggable={false}
                onPointerDown={(event) => {
                    start.current = event.clientX;
                    swiped.current = false;
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={(event) => {
                    const dx = event.clientX - start.current;
                    if (Math.abs(dx) <= 32) return;
                    swiped.current = true;
                    setIndex((index + slides.length + (dx < 0 ? 1 : -1)) % slides.length);
                }}
                onClick={(event) => {
                    if (swiped.current && event.detail) event.preventDefault();
                }}
            >
                <Illustration key={index} index={index} />
                <div className={styles.copy}>
                    <b>TaxOne · SYNCORA AI+</b>
                    <div key={index} className={styles.msg}>
                        {slides[index]}
                    </div>
                </div>
                <span className={styles.go}>
                    <ArrowRight size={18} />
                </span>
            </a>
            <button
                type="button"
                className={styles.pause}
                aria-label={paused ? 'Play TaxOne slides' : 'Pause TaxOne slides'}
                onClick={() => setPaused(!paused)}
            >
                {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
            </button>
            <div className={styles.dots} aria-hidden="true">
                {slides.map((title, n) => (
                    <i key={title} className={n === index ? styles.active : undefined} />
                ))}
            </div>
        </div>
    );
}
