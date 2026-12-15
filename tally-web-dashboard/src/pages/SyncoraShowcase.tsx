import { useState } from 'react';
import { ArrowUpRight, BarChart3, BatteryFull, Boxes, Check, ChevronDown, FileText, Home, Signal, Users, Wifi } from 'lucide-react';

const screens = [
    { name: 'Sales', guide: '/guides/tally-invoice-pdf-on-mobile', action: 'Share a sales invoice', label: 'Sales this month', value: '₹2,48,500', badge: '12.8%', icon: BarChart3,
      title: 'Recent invoices', rows: [['Mehta Textiles','₹38,400'],['Aarna Traders','₹24,600'],['RK Stores','₹12,800']],
      float: 'Payment received', amount: '₹24,600', points: 'M0 90 C16 86 20 67 34 72 S51 91 70 65 S86 24 104 44 S126 66 149 42 S173 51 192 29 S213 22 228 9' },
    { name: 'Parties', guide: '/guides/tally-outstanding-on-mobile', action: 'Follow up on a payment', label: 'Payments collected', value: '₹1,64,300', badge: '8.2%', icon: Users,
      title: 'Outstanding balances', rows: [['Mehta Textiles','₹38,400'],['RK Stores','₹12,800'],['Nitya Mart','₹33,000']],
      float: 'To collect', amount: '₹84,200', points: 'M0 92 Q13 76 28 80 T58 62 T90 56 T125 37 T154 46 T190 33 T228 9' },
    { name: 'Stock', guide: '/guides/tally-stock-on-mobile', action: 'Check stock on mobile', label: 'Stock value', value: '₹6,82,400', badge: '5.6%', icon: Boxes,
      title: 'Stock on hand', rows: [['Cotton rolls','340 m'],['Denim fabric','780 m'],['Linen rolls','160 m']],
      float: 'Items in stock', amount: '1,280 m', points: 'M0 85 Q14 98 26 74 T58 65 T83 49 T115 35 T150 50 T179 25 T204 30 T228 9' },
];

export default function SyncoraShowcase() {
    const [index,setIndex] = useState(0);
    const screen = screens[index];
    return <div className="sc-demo" id="demo" role="group" aria-label="Interactive Syncora preview">
        <div className="studio" aria-hidden="true">
            <div className="studio-mac">
                <div className="studio-screen">
                    <aside>
                        <b><img src="/app_icon.svg" width="24" height="24" alt=""/> Syncora</b>
                        <span><Home/> Dashboard</span>
                        <span><FileText/> Vouchers</span>
                        {screens.map(({name,icon:Icon},i)=><span key={name} data-active={i===index}><Icon/>{name}</span>)}
                    </aside>
                    <div className="studio-overview">
                        <div className="studio-account">Nova Traders <ChevronDown/><span><Check/> Synced</span></div>
                        <div className="studio-panel">
                            <div className="studio-metrics">
                                <div>{screen.label}<strong>{screen.value} <em><ArrowUpRight/>{screen.badge}</em></strong></div>
                                <div>{screen.float}<strong>{screen.amount}</strong></div>
                            </div>
                            <svg className="studio-chart" viewBox="0 0 240 108" preserveAspectRatio="none" fill="none">
                                <defs>
                                    <linearGradient id="sc-plot" x2="0" y2="1">
                                        <stop stopColor="#5e76ff" stopOpacity=".45"/><stop offset="1" stopColor="#8cc9ff" stopOpacity=".04"/>
                                    </linearGradient>
                                    <linearGradient id="sc-ink"><stop stopColor="#8b5cf6"/><stop offset=".64" stopColor="#3e66ff"/><stop offset="1" stopColor="#0f9cff"/></linearGradient>
                                </defs>
                                {[15,40,65,90].map(y=><path key={y} d={'M0 '+y+'H230'} stroke="#d6dcea" strokeDasharray="2 2"/>)}
                                <path d={screen.points+' V108 H0Z'} fill="url(#sc-plot)"/>
                                <path key={index} className="studio-line" pathLength="1" d={screen.points} stroke="url(#sc-ink)" strokeWidth="2.8"/>
                            </svg>
                            <div className="studio-days">{['01','05','10','15','20','25','30'].map(day=><span key={day}>{day}</span>)}</div>
                        </div>
                    </div>
                </div>
            </div>
            <div className="studio-base"/>
            <div className="studio-phone">
                <div className="studio-glass">
                    <div className="studio-status">9:41 <i/><Signal/><Wifi/><BatteryFull/></div>
                    <div className="studio-account"><img width="20" height="20" src="/app_icon.svg" alt=""/>Nova Traders <ChevronDown/></div>
                    <div className="studio-tile">
                        {screen.label}
                        <strong>{screen.value}</strong>
                        <svg viewBox="0 0 240 108" fill="none" preserveAspectRatio="none">
                            <path d={screen.points} stroke="#baffee" strokeWidth="5" strokeLinecap="round"/>
                        </svg>
                    </div>
                    <div className="studio-rows">
                        <b>{screen.title}</b>
                        {screen.rows.map(([name,amount])=><div key={name}><screen.icon/>{name}<strong>{amount}</strong></div>)}
                    </div>
                    <div className="studio-dock"><Home/><Users/><FileText/><Boxes/></div>
                </div>
            </div>
        </div>
        <div className="sc-switch" role="group" aria-label="Choose sample data">
            {screens.map(({name,icon:Icon},i)=><button type="button" key={name} aria-pressed={index===i} onClick={()=>setIndex(i)}><Icon size={15}/>{name}</button>)}
        </div>
        <a className="studio-guide" href={screen.guide}>{screen.action}<ArrowUpRight size={15}/></a>
        <small className="sc-sample" aria-live="polite">Sample data<span className="sr-only"> · {screen.label} {screen.value}, {screen.float} {screen.amount}</span></small>
    </div>;
}
