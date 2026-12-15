import { useState } from 'react';
import SyncoraOrder from './SyncoraOrder';
import { ArrowRight, Boxes, FileText, Users, ShoppingBag } from 'lucide-react';

const examples = [
    { name: 'Collections', icon: Users, subject: 'Mehta Textiles', caption: 'Party ledger', field: 'Receipt amount', unit: '₹', initial: 12000,
        rows: [['Opening balance', 8400], ['Invoice #104', 30000]], guide: 'Check customer dues', path: '/guides/tally-outstanding-on-mobile' },
    { name: 'Stock', icon: Boxes, subject: 'Cotton fabric', caption: 'Stock item', field: 'Order quantity', unit: 'm', initial: 125,
        rows: [['Opening stock', 260], ['Purchase #52', 80]], guide: 'Check stock on mobile', path: '/guides/tally-stock-on-mobile' },
    { name: 'Invoice', icon: FileText, subject: 'Invoice #104', caption: 'Mehta Textiles', field: 'Show item details', unit: '₹', initial: 0,
        rows: [['Cotton · 100 m × ₹180', 18000], ['Linen · 40 m × ₹300', 12000]], guide: 'Share an invoice PDF', path: '/guides/tally-invoice-pdf-on-mobile' },
] as const;

export default function SyncoraWalkthrough() {
    const [active, setActive] = useState(-1);
    const [input, setInput] = useState(String(examples[0].initial));
    const [details, setDetails] = useState(true);
    const example = examples[Math.max(0,active)];
    const invoice = active === 2;
    const stock = active === 1;
    const amount = Number(input);
    const valid = /^\d{1,7}$/.test(input);
    const total = example.rows.reduce((sum, [,value]) => sum + value, 0);
    const balance = total - amount;
    const result = invoice ? 'Invoice total' : stock
        ? (balance < 0 ? 'Short by' : 'Stock left')
        : (balance < 0 ? 'Customer credit' : balance === 0 ? 'Settled' : 'To collect');
    const format = (n: number) => stock ? n.toLocaleString('en-IN') + ' m' : '₹' + n.toLocaleString('en-IN');
    function select(index: number) {
        setActive(index);
        setInput(String(examples[index].initial));
        setDetails(true);
    }
    return <section id="try" aria-labelledby="try-title" className="sc-try landing-container sc-section">
        <div>
            <small>Interactive demo</small>
            <h2 id="try-title">Try a day at <br/>Nova Traders.</h2>
            <p>Create a sale, record a receipt and check the stock and balance. Try it with sample data without signing in or connecting Tally.</p>
            <p className="sc-hint">For a separate ledger example, open Collections. A ₹12,000 receipt leaves ₹26,400 to collect.</p>
            <div className="sc-examples" role="group" aria-label="Choose an example">
                <button type="button" aria-current={active===-1?'true':undefined} onClick={()=>setActive(-1)}><ShoppingBag size={18}/>Sale to payment</button>
                {examples.map(({ name, icon: Icon }, index) => (
                    <button key={name} type="button" aria-current={index === active ? 'true' : undefined}
                        onClick={() => select(index)}><Icon size={18}/>{name}</button>
                ))}
            </div>
        </div>
        {active===-1 ? <SyncoraOrder/> : <div className="sc-example">
            <div className="sc-pair sc-subject">
                <div><span>{example.caption}</span><h3>{example.subject}</h3></div>
                <button type="button" onClick={() => select(active)}>Reset</button>
            </div>
            <div className="sc-lines">
                {invoice && !details ? <div className="sc-pair"><span>2 items</span><b>{format(total)}</b></div>
                    : example.rows.map(([label,value]) => <div key={label} className="sc-pair"><span>{label}</span><b>{format(value)}</b></div>)}
            </div>
            <label className="sc-pair sc-edit">{example.field}
                {invoice ? <input type="checkbox" checked={details} onChange={e => setDetails(e.target.checked)}/>
                    : <span>{example.unit}<input type="text" inputMode="numeric" maxLength={7} autoComplete="off"
                        aria-label={example.field} aria-invalid={!valid} value={input} onChange={e => setInput(e.target.value)}/></span>}
            </label>
            <div className="sc-pair sc-result" role="status" data-short={stock && balance < 0}>
                {valid ? <>{result}<strong>{format(Math.abs(balance))}</strong></> : 'Enter a whole number from 0 to 99,99,999.'}
            </div>
            <a href={example.path}>{example.guide} <ArrowRight size={16}/></a>
        </div>}
    </section>;
}
