import {useState} from 'react';
import {ArrowUpRight, CalendarDays} from 'lucide-react';
import {demoBooking} from '../config/tradeDemo.mjs';
import {inquiryUrl} from '../config/publicSales.mjs';

const tasks = [
    ['Customer dues','Wait for someone to send a statement.','Check the last synced ledger and match receipts yourself.','Check the balance in a sample ledger','/live-demo?view=ledger','Party ledger','Receivables and follow-ups','Outstanding reminders'],
    ['Stock','Call the warehouse before promising a delivery.','Check the item, unit and last sync before quoting stock.','Try a stock lookup','/live-demo?view=stock','Inventory tracker','Ask about stock visibility on your plan','Ask about stock visibility on your plan'],
    ['Invoices','Wait for a PDF from the office PC.','Preview the synced invoice and share the PDF from your phone.','Explore sample invoices','/live-demo?view=sales','Invoicing and reports','Ask about invoice sharing','Ask about mobile invoicing'],
    ['Collections','Recalculate the amount after every receipt.','Check the outstanding balance and prepare the right reminder.','Try a partial receipt','/#try','Payment reminders','Automated follow-ups','Follow-up reminders']
];
export function WorkflowCheck(){
    const [selected,setSelected]=useState(0);
    const [,before,after,label,url,live,cred,biz]=tasks[selected];
    return <section id="checkup" className="landing-container sc-section sc-check">
        <small>Free Tally workflow check</small><h2>What slows you down?</h2>
        <p>Pick a task for a practical comparison. No access to your books is needed.</p>
        <div className="sc-examples" role="group" aria-label="Choose your priority">
            {tasks.map(([name],i)=><button type="button" key={name} aria-current={i===selected?'true':undefined} onClick={()=>setSelected(i)}>{name}</button>)}
        </div>
        <div aria-live="polite">
            <div className="sc-contrast" key={selected}>
                <div><small>Manual workflow</small><h3>{before}</h3></div>
                <div><small>With Syncora</small><h3>{after}</h3><a className="sc-local" href={url}>{label} <ArrowUpRight size={16}/></a></div>
            </div>
            <details className="sc-compare"><summary>Compare options for {tasks[selected][0].toLowerCase()}</summary>
                {[[ 'LiveKeeping', live, 'https://www.livekeeping.com/' ],['Biz Analyst',biz,'https://bizanalyst.in/'],['CredFlow',cred,'https://credflow.in/']].map(([name,text,href])=>
                    <p key={name}><a href={href} target="_blank" rel="noopener noreferrer">{name} ↗</a> · {text}</p>)}
                <p>Check plan availability with each provider. A question means the feature needs confirmation.</p>
                <a className="sc-local" href="/resources/livekeeping-vs-biz-analyst-vs-syncora">Read the comparison <ArrowUpRight size={16}/></a>
            </details>
        </div>
    </section>;
}
export function DemoBooking(){
    const [day,setDay]=useState('');
    const [time,setTime]=useState('10:30');
    const [expired,setExpired]=useState(false);
    const message=demoBooking(day,time);
    return <section id="book-demo" className="landing-container sc-book">
        <div><h2>Get a personal demo</h2><p>Choose a time, Monday to Saturday (India time). Send the request on WhatsApp. Your slot is booked when our team confirms it.</p></div>
        <div className="sc-book-fields">
            <label>Preferred date<input required type="date" value={day} onChange={e=>{setDay(e.target.value);setExpired(false)}}/></label>
            <label>Time (IST)<select value={time} onChange={e=>{setTime(e.target.value);setExpired(false)}}>{['10:30','12:00','15:00','17:00'].map(t=><option key={t}>{t}</option>)}</select></label>
            {day && (!message || expired) && <span role="alert">Pick a future time from Monday to Saturday.</span>}
            <a className="sc-action" data-inquiry="schedule" aria-disabled={!message || expired}
                href={message && !expired ? inquiryUrl(message):undefined} target="_blank" rel="noopener noreferrer"
                onClick={e=>{if(!demoBooking(day,time)){e.preventDefault();setExpired(true)}}}><CalendarDays size={18}/> Request on WhatsApp</a>
        </div>
    </section>;
}
