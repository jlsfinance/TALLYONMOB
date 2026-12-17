import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, BarChart3, ChevronDown, ChevronRight } from 'lucide-react';

const months = ['Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar'];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export function monthlyAmounts(rows: {voucher_date: string; grand_total: unknown; total_amount: unknown}[]) {
    const totals = Array<number>(12).fill(0);
    for (const row of rows) {
        const month = Number(row.voucher_date?.slice(5, 7));
        if (month >= 1 && month <= 12) {
            totals[(month + 8) % 12] += Math.abs(Number(row.grand_total) || Number(row.total_amount) || 0);
        }
    }
    return totals;
}

type Summary = {
    salesTrend?: number[]; purchaseTrend?: number[];
    totalSales: number; totalPurchases: number; salesCount: number; purchaseCount: number;
    receivables: number; payables: number; debtorCount: number; creditorCount: number;
    totalReceipts: number; totalPayments: number; debitNoteTotal: number; creditNoteTotal: number;
};

export default function AndroidOverview({ data, fy }: { data: Summary; fy: string }) {
    const navigate = useNavigate();
    const [buying, setBuying] = useState(false);
    const [month, setMonth] = useState<number | null>(null);
    const trend = (buying ? data.purchaseTrend : data.salesTrend) ?? [];
    const peak = Math.max(0, ...trend);
    const active = month ?? trend.indexOf(peak);
    const amount = buying ? data.totalPurchases : data.totalSales;
    const count = buying ? data.purchaseCount : data.salesCount;
    const vouchers = [
        ['Receipt', data.totalReceipts], ['Payment', data.totalPayments],
        ['Debit Note', data.debitNoteTotal], ['Credit Note', data.creditNoteTotal],
    ] as const;

    return <section className="ao" aria-label="Financial summary">
        <div className="ao-hero">
            <div className="ao-top">
                <div className="ao-switch">
                    {['Sales', 'Purchases'].map((label, index) =>
                        <button key={label} aria-pressed={buying === !!index} onClick={() => { setBuying(!!index); setMonth(null); }}>{label}</button>)}
                </div>
                <span className="ao-reading">{peak > 0 ? <>
                    {month === null && 'Peak · '}{months[active]}
                    <b>{currency.format(trend[active])}</b>
                </> : fy}</span>
            </div>
            <button className="ao-total" onClick={() => navigate(buying ? '/purchases' : '/sales')}>
                <span aria-live="polite"><strong>{currency.format(amount)}</strong>
                    {count.toLocaleString('en-IN')} {buying ? 'purchase bills' : 'sales invoices'}
                </span>
                <ArrowUpRight aria-hidden="true" />
            </button>
            {peak > 0 && <div className="ao-chart">
                <input type="range" min="0" max="11" value={active}
                    aria-label={buying ? 'Monthly purchases' : 'Monthly sales'}
                    aria-valuetext={months[active] + ' ' + currency.format(trend[active])}
                    onChange={event => setMonth(Number(event.target.value))}/>
                {trend.map((n,i) => <div key={months[i]}>
                    <i style={{height: (n / peak * 46) + 'px'}} className={i === active ? 'ao-peak' : ''}/>
                    {months[i]}
                </div>)}
            </div>}
        </div>
        <div className="ao-dues">
            <button onClick={() => navigate('/aging-report')}>
                <span><ArrowDownLeft size={19}/>To collect</span>
                <strong>{currency.format(data.receivables)}</strong>{data.debtorCount} debtors
            </button>
            <button onClick={() => navigate('/ledgers')}>
                <span><ArrowUpRight size={19}/>To pay</span>
                <strong>{currency.format(data.payables)}</strong>{data.creditorCount} creditors
            </button>
        </div>
        <details>
            <summary>Receipts, payments &amp; notes <ChevronDown size={18}/></summary>
            {vouchers.map(([type,value]) => <button key={type} onClick={() => navigate('/vouchers', {state:{type}})}>
                {type}<b>{currency.format(value)}</b><ChevronRight size={16}/>
            </button>)}
        </details>
        <button className="ao-profit" onClick={() => navigate('/profit-loss')}>
            <BarChart3 size={18}/>Profit &amp; loss <ChevronRight size={16}/>
        </button>
    </section>;
}
