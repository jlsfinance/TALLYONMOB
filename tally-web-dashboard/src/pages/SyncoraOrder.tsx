import { useState } from 'react';
import { ArrowRight, CheckCircle2, FileText, MessageCircle } from 'lucide-react';
import { orderPreview } from '../config/tradeDemo.mjs';
import { signupPath } from '../config/publicSales.mjs';

const money = (p:number)=>'₹'+(p/100).toLocaleString('en-IN',{maximumFractionDigits:2});

export default function SyncoraOrder(){
    const [qty,setQty]=useState('10');
    const [price,setPrice]=useState('1000');
    const [receipt,setReceipt]=useState('5000');
    const [step,setStep]=useState(0);
    const sale=orderPreview(qty,price);
    const payment=orderPreview(qty,price,receipt);
    const result=step===2?payment:sale;
    const error=step===1 ? payment.error : sale.error;
    function reset(){
        setQty('10');setPrice('1000');setReceipt('5000');setStep(0);
    }
    return <div className="sc-example sc-trade">
        <div className="sc-pair sc-subject">
            <div><span>Sample company · No real entries</span><h3>Mehta Textiles</h3></div>
            <button type="button" onClick={reset}>Reset</button>
        </div>
        <ol className="sc-order-steps">
            {['Sale','Receipt','Balance'].map((label,i)=><li key={label} aria-current={step===i?'step':undefined} data-past={step>i}>{i+1} · {label}</li>)}
        </ol>
        <form onSubmit={e=>{
            e.preventDefault();
            if(error || step>=2) return;
            if(!step && payment.error) setReceipt(String(sale.bill/100));
            setStep(step+1);
        }}>
            {!step ? <>
                <div className="sc-pair"><strong>Cotton rolls</strong><span>40 in stock</span></div>
                <label className="sc-pair sc-edit">Quantity<input type="text" inputMode="numeric" value={qty} onChange={e=>setQty(e.target.value)} maxLength={2}/></label>
                <label className="sc-pair sc-edit">Rate per roll (₹)<input type="text" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} maxLength={11}/></label>
            </> : <>
                <div className="sc-trade-invoice" key={step}>
                    <div className="sc-pair"><strong><FileText size={16}/> Invoice #105</strong><b>{money(sale.bill)}</b></div>
                    <p>{qty} cotton rolls × {money(Number(price)*100)}</p>
                    <div className="sc-pair">Stock after sale <b>40 → {sale.remaining} rolls</b></div>
                    <div className="sc-pair">Party balance <b>₹0 → {money(sale.bill)}</b></div>
                </div>
                {step===1 ? <label className="sc-pair sc-edit">Receipt (₹)<input type="text" inputMode="decimal" maxLength={11} value={receipt} onChange={e=>setReceipt(e.target.value)}/></label>
                    : <div className="sc-pair">Received <b>{money(payment.paid)}</b></div>}
            </>}
            <div role="status" className="sc-pair sc-result" data-short={Boolean(error)}>
                {error || <>{step===0?'Invoice total':step===1?'After receipt':'Outstanding'}<strong>{money(step===1?payment.due:result.due)}</strong></>}
            </div>
            {step<2 ? <button className="sc-action" type="submit" disabled={!!error}>{step===0?'Create sample sale':Number(receipt)===0?'Continue without payment':'Record sample receipt'} <ArrowRight size={16}/></button>
                : <>
                    {payment.due>0 ? <div className="sc-message"><strong><MessageCircle size={17}/> WhatsApp preview · Unsent</strong><p>Hi Mehta Textiles, {money(payment.due)} is due on invoice #105. Please share the reference if already paid. Thank you, Nova Traders.</p></div>
                        : <strong className="sc-paid"><CheckCircle2 size={20}/> Paid in full. No reminder needed.</strong>}
                    <a href={signupPath} className="sc-action">Start 90-day trial <ArrowRight size={16}/></a>
                </>}
        </form>
    </div>;
}
