import {contactFor} from '../lib/invoiceEntry.mjs';

type Contact=ReturnType<typeof contactFor>;
function AddressFields({title,data,onChange}:{title:string;data:Contact;onChange:(value:Contact)=>void}) {
    return <fieldset className="grid grid-cols-2 gap-3">
        <legend className="mb-3 text-sm font-bold">{title}</legend>
        {(['name','address','gstin','state','pincode','country'] as const).map(key=>{
            const label={name:'Name',address:'Address',gstin:'GSTIN',state:'State',pincode:'PIN code',country:'Country'}[key];
            const field={className:'w-full mt-1 rounded-xl bg-[#0B1118] border border-[#314259] p-3 text-white text-base',
                value:data[key],onChange:(e:{target:{value:string}})=>onChange({...data,[key]:key==='gstin'?e.target.value.toUpperCase():e.target.value})};
            return <label key={key} className={['name','address','gstin'].includes(key)?'col-span-2':''}>{label}
                {key==='address'?<textarea rows={2} {...field}/>:<input {...field} maxLength={key==='gstin'?15:undefined}/>}
            </label>;
        })}
    </fieldset>;
}
export function InvoiceAddresses({bill,ship,same,place,setBill,setShip,setSame,setPlace}:{
    bill:Contact;ship:Contact;same:boolean;place:string;setBill:(v:Contact)=>void;
    setShip:(v:Contact)=>void;setSame:(v:boolean)=>void;setPlace:(v:string)=>void;
}) {
    return <div className="rounded-2xl bg-[#121B24] border border-[#1E2B38] text-xs text-slate-300 p-4 space-y-4">
        <AddressFields title="Bill To" data={bill} onChange={setBill}/>
        <label className="block">Place of supply (GST)
            <input value={place} onChange={e=>setPlace(e.target.value)} placeholder={bill.state || 'State'}
                className="mt-1 w-full bg-[#0B1118] text-base text-white p-3 rounded-xl border border-[#314259]"/>
        </label>
        <label className="flex items-center gap-3 py-2 text-sm font-bold">
            <input type="checkbox" className="h-5 w-5 accent-emerald-400" checked={same}
                onChange={e=>setSame(e.target.checked)}/> Ship To · Same as Billing
        </label>
        {!same && <AddressFields title="Ship To" data={ship} onChange={setShip}/>}
    </div>;
}
