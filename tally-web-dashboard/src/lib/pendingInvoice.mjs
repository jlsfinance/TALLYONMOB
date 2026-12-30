import {mrpValues} from './pdfMrp.mjs';
import {addMark} from './invoiceMarks.mjs';
import {createInvoicePdf} from './invoicePdfDocument.mjs';
import {numberToWords} from './amountInWords.mjs';
import {formatShortDate} from './tallyDetails.mjs';

const money = n => Number(n || 0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const join = (...values) => values.filter(Boolean).join(', ');
const date = d => formatShortDate(d).replace(/ (\w+) \d\d(\d\d)$/, '-$1-$2');

export function pendingInvoice({invoice:v,items,statusLabel,heading="Tax Invoice",purchase=false}, c, hidden=[]) {
    const doc = createInvoicePdf();
    const show = key => !hidden.includes(key);
    const field = (key,value) => show(key) ? value : '';
    const line = (y,x=12,end=198) => doc.line(x,y,end,y);
    const vertical = (x,y,end) => doc.line(x,y,x,end);
    function cell(x,y,w,value,bold=false,align='left',size=9) {
        const text = String(value ?? '').replace(/\s+/g,' ').trim();
        if (!text) return;
        doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size);
        const scale = Math.min(1,(w-2)/doc.getTextWidth(text));
        const offset = align==='right' ? w-1 : align==='center' ? w/2 : 1;
        doc.setFontSize(size*scale).text(text,x+offset,y,{align});
    }
    const label = (key,title,value) => show(key) ? title+' : '+(value||'') : '';
    const state = (key,name,gstin) => label(key,'State Name',name && name+(gstin ? ', Code : '+gstin.slice(0,2) : ''));
    const buyer = v.party_mailing_name || v.party_ledger_name;
    const seller = field('company',c.name);
    const prices = mrpValues(items);
    const showMrp = prices.length > 0;
    const columns = showMrp ? [12,19,61,80,92,111,129,147,156,172,198] : [12,19,79,98,110,129,147,156,172,198];
    function discount(item) {
        const percent=Number(item.discount_percent || 0);
        if (item.discount_type!=='AMOUNT' && percent) return percent+'%';
        const amount=Number(item.discount_amount ?? (item.discount_type==='AMOUNT' ? item.discount_value : 0));
        return amount ? money(amount) : '-';
    }
    const rows = items.map((r,i)=>[
        field('sno',i+1),field('name',r.stock_item_name),field('hsn',r.hsn_code),
        field('gst',r.gst_rate+' %'),field('qty',r.quantity+' '+field('unit',r.unit||'')),
        ...(showMrp ? [prices[i] ? money(prices[i]) : ''] : []),field('rate',money(r.rate)),field('unit',r.unit),field('discount',discount(r)),field('amount',money(r.amount))
    ]);
    const taxes = [['CGST',v.cgst_amount],['SGST',v.sgst_amount],['IGST',v.igst_amount],['Cess',v.cess_amount]]
        .filter(([name,n])=>Number(n) && show(name==='Cess'?'cessTotal':name.toLowerCase()));
    const tax = taxes.reduce((s,[,n])=>s+Number(n),0);
    const charges = [
        ...(show('adjustments') ? (v.adjustments || []).map(a=>[a.label,a.amount]) : []),
        ...taxes,['Round Off',field('round',v.round_off)]
    ].filter(([,n])=>Number(n));
    const units = new Set(items.map(i=>i.unit||''));
    const qty = Number(items.reduce((s,i)=>s+i.quantity,0).toFixed(6));
    const totalQty = units.size===1 ? qty+' '+field('unit',items[0].unit||'') : '';
    // Only split posted tax by rate when the line values reconcile to the bill.
    const inter = Number(v.igst_amount)>0;
    const heads = (inter ? ['IGST'] : ['CGST','SGST']).filter(k=>show(k.toLowerCase()));
    if(Number(v.cess_amount) && show('cessTotal')) heads.push('Cess');
    const posted = heads.map(k=>Number(v[k.toLowerCase()+'_amount']||0));
    const bases = new Map();
    for(const item of items) bases.set(item.gst_rate,(bases.get(item.gst_rate)||0)+item.amount);
    if (bases.size === 1 && v.item_subtotal != null) bases.set(items[0].gst_rate,v.taxable_amount);
    const groups = [...bases].map(([gst,base])=>{
        const percent = gst/(inter?1:2);
        return {base,percent,amounts:heads.map(()=>Math.round(base*percent)/100)};
    });
    const matches = (a,b)=>Math.round(a*100)===Math.round(b*100);
    const exact = groups.length && groups.length<=10 && !heads.includes('Cess') &&
        matches(groups.reduce((n,r)=>n+r.base,0),v.taxable_amount) &&
        posted.every((n,i)=>matches(n,groups.reduce((sum,r)=>sum+r.amounts[i],0)));
    const summary = exact ? groups : [{base:v.taxable_amount,amounts:posted}];
    const shift = show('summary') ? 5+4*(summary.length-1) : 0;
    const end = 218-shift;

    function header() {
        doc.setLineWidth(0.16).setDrawColor(65);
        cell(12,10,186,heading,true,'center',12);
        doc.rect(12,12,186,end-12);
        vertical(105,12,112);
        function block(y,values,highlight) {
            values.forEach((value,i)=>cell(12,y+i*4.1,93,value,i===highlight));
        }
        block(16,[seller,field('address',c.address),label('gstin','GSTIN/UIN',c.gstin),
            state('state',c.state,field('gstin',c.gstin)),label('phone','Contact',c.phone||c.phone_number),
            label('email','E-Mail',c.email)],0);
        line(38,12,105);
        if (show('ship')) {
            block(42,['Consignee (Ship to)',v.consignee_name||buyer,
                field('partyAddress',join(v.consignee_address||(!v.consignee_name?v.party_address:''),v.consignee_pincode||(!v.consignee_name?v.party_pincode:''))),
                label('partyGstin','GSTIN/UIN',v.consignee_gstin||(!v.consignee_name?v.party_gstin:'')),
                state('partyState',v.consignee_state||(!v.consignee_name?v.party_state:''),field('partyGstin',v.consignee_gstin||(!v.consignee_name?v.party_gstin:'')))],1);
            line(60,12,105);
        }
        block(show('ship')?64:42,['Buyer (Bill to)',buyer,field('partyAddress',join(v.party_address,v.party_pincode)),
            label('partyGstin','GSTIN/UIN',v.party_gstin),state('partyState',v.party_state,field('partyGstin',v.party_gstin)),
            label('place','Place of Supply',v.place_of_supply)],1);
        const refs = [
            ['Invoice No.',v.invoice_number,'Dated',date(v.invoice_date)],
            ['Delivery Note',field('dispatch',v.delivery_note),'Mode/Terms of Payment',field('terms',v.payment_terms||v.paymentMode)],
            ['Reference No. & Date',field('reference',join(v.reference_number,date(v.reference_date))),'Other References',field('other',v.other_references)],
            ["Buyer's Order No.",field('orders',v.buyers_order_number),'Dated',field('orders',date(v.buyers_order_date))],
            ['Dispatch Doc No.',v.dispatch_doc_no,'Delivery Note Date',date(v.delivery_note_date)],
            ['Dispatched through',v.dispatch_through,'Destination',v.destination],
            ['Vessel/Flight No. / Vehicle No.',v.vessel_flight_no || v.vehicle_number || v.eway_vehicle_number,'Place of receipt by shipper',v.place_of_receipt],
            ['City/Port of Loading',v.port_of_loading,'City/Port of Discharge',v.port_of_discharge]
        ];
        refs.forEach(([a,b,d,e],i)=>{
            const y=12+i*9;
            cell(105,y+3.5,46,a,false,'left',8);
            cell(151,y+3.5,47,d,false,'left',8);
            if(i<4 || show('dispatch')) {
                cell(105,y+8,46,b,true);
                cell(151,y+8,47,e,true);
            }
            line(y+9,105);
        });
        vertical(151,12,84);
        cell(105,88,93,'Terms of Delivery');
        cell(105,93,93,field('terms',v.terms_of_delivery));
        line(112);
        line(120);
        columns.slice(1,-1).forEach(x=>vertical(x,112,end));
        ['Sl. No.','Description of Goods','HSN/SAC','GST Rate','Quantity',...(showMrp ? ['MRP'] : []),'Rate','per','Discount','Amount'].forEach((s,i)=>
            cell(columns[i],117,columns[i+1]-columns[i],s,false,'center',8));
    }

    let y=125;
    function nextRow() {
        if (y>end-8) {
            cell(12,224,186,'Continued on next page',false,'right');
            doc.addPage();
            header();
            y=125;
        }
        if ((y-125)%10===0 && y<end-8) doc.setFillColor(239).rect(12.2,y-3.6,185.6,4.5,'F');
    }
    header();
    for(const row of rows) {
        nextRow();
        row.forEach((s,i)=>cell(columns[i],y,columns[i+1]-columns[i],s,[1,4,row.length-1].includes(i),i===1?'left':'right'));
        y+=5;
    }
    nextRow();
    line(y-4,172);
    cell(172,y,26,field('taxable',money(v.item_subtotal ?? v.taxable_amount)),false,'right');
    y+=6;
    for(const [name,n] of charges) {
        nextRow();
        cell(19,y,60,name,true,'right');
        cell(172,y,26,money(n),true,'right');
        y+=5;
    }
    line(end-6);
    cell(19,end-1.5,60,'Total',true,'right');
    cell(columns[4],end-1.5,columns[5]-columns[4],field('qty',totalQty),true,'right');
    cell(172,end-1.5,26,field('total','Rs. '+money(v.net_amount)),true,'right',10);
    doc.rect(12,end,186,283-end);
    if(show('words') && show('total')) {
        cell(12,end+3.5,186,'Amount Chargeable (in words)',false,'left',8);
        cell(12,end+8,186,'INR '+numberToWords(v.net_amount),true);
    }
    cell(170,end+3.5,28,'E. & O.E.',false,'right',8);
    const top=end+10;
    line(top);
    if(show('summary') && heads.length) {
        const width=110/heads.length;
        cell(12,top+5,46,'Taxable Value',true,'center',8);
        cell(168,top+5,30,'Total Tax Amount',true,'center',8);
        vertical(168,top,239);
        line(top+4,58,168);
        line(top+8);
        heads.forEach((key,i)=>{
            const x=58+i*width;
            vertical(x,top,239);
            vertical(x+width*.38,top+4,239);
            cell(x,top+3,width,key==='SGST'?'SGST/UTGST':key,true,'center',8);
            cell(x,top+7,width*.38,'Rate',false,'center',8);
            cell(x+width*.38,top+7,width*.62,'Amount',false,'center',8);
        });
        const drawTax = ({base,percent,amounts},y,total=false)=>{
            if(total) cell(12,y,15,'Total',true,'left',8);
            cell(27,y,31,field('taxable',money(base)),total,'right',8);
            amounts.forEach((amount,i)=>{
                const x=58+i*width;
                if(percent!=null && show('gst')) cell(x,y,width*.38,percent+'%',false,'right',8);
                cell(x+width*.38,y,width*.62,money(amount),total,'right',8);
            });
            cell(168,y,30,money(amounts.reduce((n,a)=>n+a,0)),total,'right',8);
        };
        summary.forEach((row,i)=>drawTax(row,top+11+4*i));
        line(235);
        drawTax({base:v.taxable_amount,amounts:posted},238,true);
        line(239);
        if(show('words')) cell(12,243,186,'Tax Amount (in words) : INR '+numberToWords(tax),true);
    }
    if(!purchase && show('declaration')) {
        cell(12,251,92,'Declaration');
        cell(12,255,92,'We declare that this invoice shows the actual price of',false,'left',8);
        cell(12,259,92,'the goods described and that all particulars are true and correct.',false,'left',8);
    }
    const bank = [label('bank','Bank Name',c.bank_name),label('account','A/c No.',c.bank_account_no),
        label('branch','Branch',c.bank_branch),label('ifsc','IFS Code',c.bank_ifsc)].filter(Boolean);
    if(!purchase && bank.length) {
        cell(105,246.5,93,"Company's Bank Details",true);
        bank.forEach((s,i)=>cell(105,250+i*3.2,93,s,false,'left',8));
    }
    line(260);
    if(show('sign')) {
        vertical(105,260,283);
        cell(12,264,93,purchase?"Supplier's Seal and Signature":"Customer's Seal and Signature");
        const marked=!purchase && show('company') && (c.invoiceMark?.signed || c.invoiceMark?.seal);
        if(marked){
            cell(105,264,32,'Pre Authenticated by',true,'left',7);
            cell(105,273,32,'Authorised Signatory',false,'left',7);
            cell(105,277,32,'Name :');
            cell(105,281,32,'Designation :');
            cell(137,264,61,'for '+seller,true,'right');
            addMark(doc,c,139,265,56,hidden);
            cell(137,282,61,'Issuing Signatory',false,'right',8);
        } else {
            cell(105,264,46,'Pre Authenticated by',true);
            cell(151,264,47,'for '+(seller),true,'right');
            ['Authorised Signatory','Issuing Signatory'].forEach((title,i)=>{
                const x=105+46*i;
                cell(x,274,46,title);
                cell(x,278,46,'Name :');
                cell(x,282,46,'Designation :');
            });
        }
    }
    for(let i=1;i<=doc.getNumberOfPages();i++) {
        doc.setPage(i);
        if (!statusLabel) {
            if(doc.getNumberOfPages()>1) cell(12,289,186,i+' / '+doc.getNumberOfPages(),false,'center',8);
            continue;
        }
        doc.setTextColor(230,230,230);
        cell(12,289,186,statusLabel+'    |    '+i+' / '+doc.getNumberOfPages(),false,'center',7);
    }
    return doc;
}
