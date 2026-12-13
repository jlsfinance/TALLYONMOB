import { useState, type PointerEvent } from 'react';
import { ArrowUpRight, BarChart3, BatteryFull, Boxes, Check, ChevronDown, FileText, Home, IndianRupee, Signal, Users, Wifi } from 'lucide-react';

const screens = [
    { name: 'Sales', label: 'Sales this month', value: '₹2,48,500', badge: '12.8%', icon: BarChart3,
      title: 'Recent invoices', rows: [['Mehta Textiles','₹38,400'],['Aarna Traders','₹24,600'],['RK Stores','₹12,800']],
      float: 'Payment received', amount: '₹24,600', points: 'M0 90 C16 86 20 67 34 72 S51 91 70 65 S86 24 104 44 S126 66 149 42 S173 51 192 29 S213 22 228 9' },
    { name: 'Parties', label: 'Payments collected', value: '₹1,64,300', badge: '8.2%', icon: Users,
      title: 'Outstanding balances', rows: [['Mehta Textiles','₹38,400'],['RK Stores','₹12,800'],['Nitya Mart','₹33,000']],
      float: 'To collect', amount: '₹84,200', points: 'M0 92 Q13 76 28 80 T58 62 T90 56 T125 37 T154 46 T190 33 T228 9' },
    { name: 'Stock', label: 'Stock value', value: '₹6,82,400', badge: '5.6%', icon: Boxes,
      title: 'Stock on hand', rows: [['Cotton rolls','340 m'],['Denim fabric','780 m'],['Linen rolls','160 m']],
      float: 'Items in stock', amount: '1,280 m', points: 'M0 85 Q14 98 26 74 T58 65 T83 49 T115 35 T150 50 T179 25 T204 30 T228 9' },
];

export default function SyncoraShowcase() {
    const [index,setIndex] = useState(0);
    const screen = screens[index];
    function tilt(event: PointerEvent<HTMLDivElement>) {
        if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const stage = event.currentTarget;
        const rect = stage.getBoundingClientRect();
        stage.style.setProperty('--turn', ((event.clientX - rect.left) / rect.width - .5) * 15 + 'deg');
        stage.style.setProperty('--pitch', (.5 - (event.clientY - rect.top) / rect.height) * 12 + 'deg');
    }
    return <div className="sc-demo" id="demo" aria-label="Interactive Syncora preview">
        <div className="sc-stage" onPointerMove={tilt} onPointerLeave={e=>{
            e.currentTarget.style.removeProperty('--turn');
            e.currentTarget.style.removeProperty('--pitch');
        }}>
            <div className="sc-model" aria-hidden="true">
                <div className="sc-ring"/><div className="sc-ring sc-ring-outer"/>
                <div className="sc-bars"><i/><i/><i/><i/></div>
                <div className="sc-phone">
                    <div className="sc-display">
                        <div className="sc-status">9:41 <span/><Signal/><Wifi/><BatteryFull/></div>
                        <div className="sc-brand"><img width="26" height="26" src="/app_icon.svg" alt=""/>Nova Traders <ChevronDown size={13}/><b>NT</b></div>
                        <div className="sc-chart" key={screen.name}>
                            <small>{screen.label}</small>
                            <strong>{screen.value}</strong>
                            <span><ArrowUpRight size={13}/>{screen.badge}</span>
                            <svg viewBox="0 0 240 108" fill="none">
                                <defs><linearGradient id="sc-plot" x2="0" y2="1"><stop stopColor="#72efff" stopOpacity=".65"/><stop offset="1" stopColor="#72efff" stopOpacity="0"/></linearGradient></defs>
                                {[15,40,65,90].map(y=><path key={y} d={'M0 '+y+'H230'} stroke="#ffffff38" strokeDasharray="3 4"/>)}
                                <path d={screen.points+' V108 H0Z'} fill="url(#sc-plot)"/>
                                <path d={screen.points} stroke="#a2fff4" strokeWidth="3"/>
                                <circle cx="228" cy="9" r="6" fill="#60efdb" stroke="white" strokeWidth="3"/>
                            </svg>
                            <div><span>01</span><span>08</span><span>15</span><span>22</span><span>30</span></div>
                        </div>
                        <div className="sc-records"><b>{screen.title}</b>
                            {screen.rows.map(([name,amount])=><div key={name}><screen.icon/>{name}<strong>{amount}</strong></div>)}
                        </div>
                        <div className="sc-dock"><Home/><Users/><FileText/><Boxes/></div>
                    </div>
                </div>
                <div className="sc-coin"><IndianRupee strokeWidth={2.5}/></div>
                <div className="sc-receipt"><Check/><div>{screen.float}<strong>{screen.amount}</strong></div></div>
            </div>
        </div>
        <div className="sc-switch" role="group" aria-label="Choose sample data">
            {screens.map(({name,icon:Icon},i)=><button type="button" key={name} aria-pressed={index===i} onClick={()=>setIndex(i)}><Icon size={15}/>{name}</button>)}
        </div>
        <small className="sc-sample" aria-live="polite">Sample data<span className="sr-only"> · {screen.label} {screen.value}, {screen.float} {screen.amount}</span></small>
    </div>;
}
