import {useState, type ReactNode} from 'react';
import {searchMasters} from '../lib/voucherMasters.mjs';
import {contactFor} from '../lib/invoiceEntry.mjs';

type Contact=ReturnType<typeof contactFor>;
type PartyLedger = {name:string};

function DeliveryPicker({ledgers, onChange}:{ledgers:PartyLedger[]; onChange:(value:Contact)=>void}) {
    const [query,setQuery] = useState<string|null>(null);
    const matches = query === null ? [] : searchMasters(ledgers,query);
    const apply = (ledger?:PartyLedger) => {
        onChange(contactFor(ledger));
        setQuery(null);
    };
    return <div className="col-span-2 space-y-2">
        <div className="flex flex-wrap gap-3 text-sm font-bold text-[#00E599]">
            <button type="button" aria-expanded={query!==null} className="py-2"
                onClick={()=>setQuery(query===null ? '' : null)}>Select Ledger</button>
            <button type="button" className="py-2" onClick={()=>apply()}>Clear &amp; enter manually</button>
        </div>
        {query!==null && <div className="space-y-2">
            <input autoFocus type="search" aria-label="Search delivery ledgers" placeholder="Search party or GSTIN"
                className="w-full rounded-xl bg-[#0B1118] p-3 text-base text-white"
                value={query} onChange={e=>setQuery(e.target.value)}
                onKeyDown={e=>{if(e.key==='Escape') setQuery(null); if(e.key==='Enter') e.preventDefault();}}/>
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-700">
                {matches.slice(0,50).map((row:PartyLedger)=>{
                    const details=contactFor(row);
                    return <button type="button" key={row.name} onClick={()=>apply(row)}
                        className="block w-full text-left py-3 break-words">
                        <strong className="block text-sm text-white">{row.name}</strong>
                        {[details.address,details.state,details.gstin].filter(Boolean).join(' · ')}
                    </button>;
                })}
            </div>
            {!matches.length && <p role="status">No matching ledger. Enter the address below.</p>}
            {matches.length>50 && <p>Showing 50 results. Refine your search.</p>}
        </div>}
        <p>Type the delivery details below or copy them from a ledger. Edits only apply to this invoice.</p>
    </div>;
}

type Visibility = (key:string) => boolean;
function AddressFields({title,data,onChange,children,hide}:{hide:Visibility;children?:ReactNode;title:string;data:Contact;onChange:(value:Contact)=>void}) {
    const fields = {name:'party_mailing_name',address:'party_address',gstin:'party_gstin',state:'party_state',pincode:'party_pincode',country:'party_country'};
    const billing = title === 'Bill To';
    if (billing && Object.values(fields).every(hide)) return null;
    return <fieldset className="min-w-0 grid grid-cols-2 gap-3">
        <legend className="mb-3 text-sm font-bold">{title}</legend>
        {children}
        {(['name','address','gstin','state','pincode','country'] as const).map(key=>{
            if (hide(billing ? fields[key] : 'consignee_'+key)) return null;
            const label={name:'Name',address:'Address',gstin:'GSTIN',state:'State',pincode:'PIN code',country:'Country'}[key];
            const field={'aria-label':label,className:'w-full mt-1 rounded-xl bg-[#0B1118] border border-[#314259] p-3 text-white text-base',
                value:data[key],onChange:(e:{target:{value:string}})=>onChange({...data,[key]:key==='gstin'?e.target.value.toUpperCase():e.target.value})};
            return <label key={key} className={['name','address','gstin'].includes(key)?'col-span-2':''}>{label}
                {key==='address'?<textarea rows={2} {...field}/>:<input {...field} maxLength={key==='gstin'?15:undefined}/>}
            </label>;
        })}
    </fieldset>;
}
export function InvoiceAddresses({ledgers,bill,ship,same,place,setBill,setShip,setSame,setPlace,hide=()=>false}:{
    hide?:Visibility;
    ledgers:PartyLedger[];bill:Contact;ship:Contact;same:boolean;place:string;setBill:(v:Contact)=>void;
    setShip:(v:Contact)=>void;setSame:(v:boolean)=>void;setPlace:(v:string)=>void;
}) {
    if (same && ['party_mailing_name','party_address','party_gstin','party_state','party_pincode','party_country','place_of_supply','same_address'].every(hide)) return null;
    return <div className="rounded-2xl bg-[#121B24] border border-[#1E2B38] text-xs text-slate-300 p-4 space-y-4">
        <AddressFields hide={hide} title="Bill To" data={bill} onChange={setBill}/>
        <label hidden={hide('place_of_supply')} className="block">Place of supply (GST)
            <input value={place} onChange={e=>setPlace(e.target.value)} placeholder={bill.state || 'State'}
                className="mt-1 w-full bg-[#0B1118] text-base text-white p-3 rounded-xl border border-[#314259]"/>
        </label>
        <label hidden={same && hide('same_address')} className="flex items-center gap-3 py-2 text-sm font-bold">
            <input type="checkbox" className="h-5 w-5 accent-emerald-400" checked={same}
                onChange={e=>setSame(e.target.checked)}/> Ship To · Same as Billing
        </label>
        {!same && <AddressFields hide={hide} title="Ship To" data={ship} onChange={setShip}>
            <DeliveryPicker ledgers={ledgers} onChange={setShip}/>
        </AddressFields>}
    </div>;
}
