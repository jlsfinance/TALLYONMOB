import fonts from './invoiceFonts/fonts.mjs';
import {mrpValues} from './pdfMrp.mjs';
import {addMark} from './invoiceMarks.mjs';
import {createInvoicePdf} from './invoicePdfDocument.mjs';
import {numberToWords} from './amountInWords.mjs';
import {formatShortDate,extractVoucherExtendedDetails} from './tallyDetails.mjs';

const money = n => Number(n || 0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const join = (...values) => values.filter(Boolean).join(', ');
const date = d => formatShortDate(d).replace(/ (\w+) \d\d(\d\d)$/, '-$1-$2');

export const isRaiGrid = items => items.length > 0 && items.every(({raw_data:m,quantity,amount})=>
        m?.print_format==='rai-v1' && m.print_design && m.print_size_cm &&
        /^\d+\.\d{2}$/.test(m.print_net_rate) && Number(quantity)>0 &&
        Math.abs(Number(m.print_net_rate)*Number(quantity)-Number(amount))<0.0051);

export function pendingInvoice({invoice:v,items,statusLabel,heading="Tax Invoice",purchase=false,eInvoiceQr=''}, c, hidden=[]) {
    const doc = createInvoicePdf('letter','pt');
    for(const [style,data] of Object.entries(fonts)) {
        const file='InvoiceSans-'+style+'.ttf';
        doc.addFileToVFS(file,data);
        doc.addFont(file,'InvoiceSans',style==='Regular'?'normal':style.toLowerCase());
    }
    const show = key => !hidden.includes(key);
    const field = (key,value) => show(key) ? value : '';
    const line = (y,x=33,end=494) => doc.line(x,y,end,y);
    const vertical = (x,y,end) => doc.line(x,y,x,end);
    function cell(x,y,w,value,bold=false,align='left',size=9.5,italic=false) {
        const text = String(value ?? '').replace(/\s+/g,' ').trim();
        if (!text) return;
        doc.setFont('InvoiceSans',(bold?'bold':'')+(italic?'italic':'') || 'normal').setFontSize(size);
        // Tally prints wider glyphs. Fit horizontally without lowering the baseline.
        const width = doc.getTextWidth(text);
        const horizontalScale = Math.min(1.1,(w-5)/width);
        const space = w-width*horizontalScale;
        const offset = align==='right' ? space-2.5 : align==='center' ? space/2 : 2.5;
        doc.text(text,x+offset,y,{horizontalScale});
    }
    const label = (key,title,value) => show(key) ? title+' : '+(value||'') : '';
    const state = (key,name,gstin) => label(key,'State Name',name && name+(gstin ? ', Code : '+gstin.slice(0,2) : ''));
    const buyer = v.party_mailing_name || v.party_ledger_name;
    const seller = field('company',c.name);
    const prices = mrpValues(items);
    function discount(item) {
        const percent=Number(item.discount_percent || 0);
        if (item.discount_type!=='AMOUNT' && percent) return percent+'%';
        const amount=Number(item.discount_amount ?? (item.discount_type==='AMOUNT' ? item.discount_value : 0));
        return amount ? money(amount) : '';
    }
    // The description absorbs optional columns. Use the same bounds for all totals.
    // Use only stock-row metadata validated against the Tally quantities and amounts.
    const garment = isRaiGrid(items);
    const columns = (garment ? [
        ['hsn','HSN Code',49,r=>r.hsn_code],
        ['gst','GST',36,r=>(r.gst_rate||0)+' %'],
        ['name','Design No',0,r=>r.raw_data.print_design],
        ['size','Size in cm',48,r=>r.raw_data.print_size_cm],
        ['qty','Qty',44,r=>r.quantity+' '+field('unit',r.unit||'')],
        ['rate','Rate',46,r=>money(r.rate)],
        ['discount','Discount',45,discount],
        ...(show('rate') && show('discount') ? [['net','Net Rate',51,r=>money(r.raw_data.print_net_rate)]] : []),
        ['amount','Taxable Value',68,r=>money(r.amount)]
    ] : [
        ['sno','Sl',14,(_,i)=>i+1],
        ['name','Description of Goods',0,r=>r.stock_item_name],
        ['hsn','HSN/SAC',46,r=>r.hsn_code],
        ['gst','GST',30,r=>(r.gst_rate||0)+' %'],
        ['qty','Quantity',46,r=>r.quantity+' '+field('unit',r.unit||'')],
        ...(prices.some(Boolean) ? [['mrp','MRP',44,(_,i)=>prices[i]?money(prices[i]):'']] : []),
        ['rate','Rate',46,r=>money(r.rate)],
        ['unit','per',20,r=>r.unit],
        ...(items.some(discount) ? [['discount','Discount',43,discount]] : []),
        ['amount','Amount',67,r=>money(r.amount)]
    ]).filter(([key])=>show(key) || ['name','qty','amount'].includes(key));
    let x=33;
    const free=461-columns.reduce((sum,col)=>sum+col[2],0);
    const grid=columns.map(([key,title,width,get])=>{
        const col={key,title,x,w:width||free,get};
        x+=col.w;
        return col;
    });
    const column = key=>grid.find(col=>col.key===key);
    function right({x,w},y,text,bold=false,size=9.5,italic=false) {
        cell(x,y,w,text,bold,'right',size,italic);
    }
    const taxes = [['CGST',v.cgst_amount],['SGST',v.sgst_amount],['IGST',v.igst_amount],['Cess',v.cess_amount]]
        .filter(([name,n])=>Number(n) && show(name==='Cess'?'cessTotal':name.toLowerCase()));
    const tax = taxes.reduce((s,[,n])=>s+Number(n),0);
    const charges = [
        ...(show('adjustments') ? (v.adjustments || []).map(a=>[a.label,a.amount]) : []),
        ...taxes,['Round Off',field('round',v.round_off)]
    ].filter(([,n])=>Number(n));
    const units = new Set(items.map(i=>i.unit||''));
    const qty = Number(items.reduce((s,i)=>s+Number(i.quantity||0),0).toFixed(6));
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
    const shift = show('summary') && heads.length ? 9.4*(summary.length-2) : -48;
    const end = 561-shift;
    const address = (a,pin)=>join(a,pin && !String(a||'').includes(String(pin)) ? pin : '');
    const {eInvoice:ei,ewayBill:ew,hasEwayBill}=extractVoucherExtendedDetails(v,v.party_ledger);
    const qrImage=show('irnQr') && ei.qrCode && eInvoiceQr;
    const irn=field('irn',ei.irn);
    const ack=field('ack',ei.ackNo);
    const ackDate=field('ack',ei.ackDate);
    const eway=field('eway',ew.billNumber);
    const rows=[];
    if(irn) {
        rows.push(['IRN',irn.slice(0,44)]);
        if(irn.length>44) rows.push(['',irn.slice(44)]);
    }
    if(ack) rows.push(['Ack No.',ack]);
    if(ackDate) rows.push(['Ack Date',date(ackDate)]);
    const offset=qrImage?116:rows.length?rows.length*11+12:0;
    const headerTop=29+offset;
    const gridStart=285+offset;
    const transport=[];
    if(show('eway') && hasEwayBill) {
        const details=[ew.billDate && 'E-Way Date: '+date(ew.billDate),
            ew.distanceKm && 'Distance: '+ew.distanceKm+' km',ew.transportMode && 'Mode: '+ew.transportMode];
        const carrier=[ew.transporterName && 'Transporter: '+ew.transporterName,
            ew.transporterId && 'ID: '+ew.transporterId];
        for(const parts of [details,carrier]) if(parts.some(Boolean)) transport.push(parts.filter(Boolean).join('   '));
    }
    function header() {
        doc.setLineWidth(0.6).setDrawColor(0);
        cell(33,26,461,heading,true,'center',11);
        if(offset) {
            cell(381,26,113,ei.cancelled?'e-Invoice (Cancelled)':'e-Invoice',true,'center',9);
            if(qrImage) doc.addImage(qrImage,'PNG',384,34,106,106);
            rows.forEach(([name,value],i)=>{
                const y=headerTop-15-(rows.length-1-i)*11;
                cell(33,y,50,name,false,'left',8.5);
                if(name) cell(83,y,7,':',true);
                cell(90,y,285,value,true,'left',8.5);
            });
        }
        doc.rect(33,headerTop,461,end-headerTop);
        vertical(265,headerTop,gridStart);
        function block(y,values,highlight) {
            values.filter(Boolean).forEach(value=>{
                cell(33,y,232,value,value===highlight);
                y+=10.3;
            });
        }
        block(headerTop+11,[seller,field('address',c.address),label('gstin','GSTIN/UIN',c.gstin),
            state('state',c.state,field('gstin',c.gstin)),label('phone','Contact',c.phone||c.phone_number),
            label('email','E-Mail',c.email)],seller);
        line(headerTop+66,33,265);
        const contact=v.party_phone||v.party_mobile;
        let buyerY=headerTop+75;
        if (show('ship')) {
            const ship=v.consignee_name||buyer;
            const gst=v.consignee_gstin||(!v.consignee_name?v.party_gstin:'');
            const phone=v.consignee_phone||(!v.consignee_name?contact:'');
            block(headerTop+74,['Consignee (Ship to)',ship,
                field('partyAddress',address(v.consignee_address||(!v.consignee_name?v.party_address:''),v.consignee_pincode||(!v.consignee_name?v.party_pincode:''))),
                gst && label('partyGstin','GSTIN/UIN',gst),
                state('partyState',v.consignee_state||(!v.consignee_name?v.party_state:''),field('partyGstin',gst)),
                phone && label('partyPhone','Contact',phone)],ship);
            buyerY=offset+(gst && phone ? 166 : 156);
            line(buyerY-8,33,265);
        }
        block(buyerY,['Buyer (Bill to)',buyer,field('partyAddress',address(v.party_address,v.party_pincode)),
            v.party_gstin && label('partyGstin','GSTIN/UIN',v.party_gstin),state('partyState',v.party_state,field('partyGstin',v.party_gstin)),
            label('place','Place of Supply',v.place_of_supply),contact && label('partyPhone','Contact',contact)],buyer);
        const refs = [
            ['Invoice No.',v.invoice_number,'Dated',date(v.invoice_date)],
            ['Delivery Note',field('dispatch',v.delivery_note),'Mode/Terms of Payment',field('terms',v.payment_terms||v.paymentMode)],
            ['Reference No. & Date',field('reference',join(v.reference_number,date(v.reference_date))),'Other References',field('other',v.other_references)],
            ["Buyer's Order No.",field('orders',v.buyers_order_number),'Dated',field('orders',date(v.buyers_order_date))],
            ['Dispatch Doc No.',v.dispatch_doc_no,'Delivery Note Date',date(v.delivery_note_date)],
            ['Dispatched through',v.dispatch_through,'Destination',v.destination],
            ['Vessel/Flight No. / Vehicle No.',v.vessel_flight_no || v.vehicle_number || field('eway',ew.vehicleNumber),'Place of receipt by shipper',v.place_of_receipt],
            ['City/Port of Loading',v.port_of_loading,'City/Port of Discharge',v.port_of_discharge]
        ];
        refs.forEach(([a,b,d,e],i)=>{
            const y=headerTop+i*23.25;
            if(i===0 && eway) {
                cell(265,y+8,80,a,false,'left',8.5);
                cell(265,y+20,80,b,true);
                cell(345,y+8,78,'e-Way Bill No.',false,'left',8.5);
                cell(345,y+20,78,eway,true);
                cell(423,y+8,71,d,false,'left',8.5);
                cell(423,y+20,71,e,true);
                vertical(345,y,y+23.25);
                vertical(423,y,y+23.25);
                line(y+23.25,265);
                return;
            }
            cell(265,y+8,115,a,false,'left',8.5);
            cell(380,y+8,114,d,false,'left',8.5);
            if(i<4 || show('dispatch')) {
                cell(265,y+20,115,b,true);
                cell(380,y+20,114,e,true);
            }
            line(y+23.25,265);
        });
        vertical(380,headerTop+(eway?23.25:0),headerTop+186);
        cell(265,headerTop+194,229,'Terms of Delivery',false,'left',8.5);
        cell(265,headerTop+206,229,field('terms',v.terms_of_delivery));
        transport.forEach((info,i)=>cell(265,headerTop+222+i*12,229,info,false,'left',8));
        line(gridStart);
        line(gridStart+21);
        for(const {x,w,key,title} of grid) {
            if(x>33) vertical(x,gridStart,end);
            cell(x,gridStart+8,w,title,false,'center',8.5);
            if(key==='sno'||key==='gst') cell(x,gridStart+18,w,key==='gst'?'Rate':'No.',false,'center',8.5);
        }
    }

    let y=gridStart+35;
    function nextRow() {
        if (y>end-16) {
            cell(33,end+13,461,'Continued on next page',false,'right');
            doc.addPage();
            header();
            y=gridStart+35;
        }
    }
    header();
    items.forEach((item,i)=>{
        nextRow();
        for(const {key,x,w,get} of grid) {
            const bold=['name','qty','amount'].includes(key);
            const align=key==='name'?'left':['unit','gst','hsn'].includes(key)?'center':'right';
            cell(x,y,w,field(key,get(item,i)),bold,align,bold?9.5:8.5);
        }
        y+=11;
    });
    const amount=column('amount');
    nextRow();
    line(y-8,amount.x+2,492);
    right(amount,y,field('taxable',money(v.item_subtotal ?? v.taxable_amount)));
    y+=16;
    for(const [name,n] of charges) {
        nextRow();
        right(column('name'),y,name,true,9.5,true);
        right(amount,y,money(n),true);
        y+=11;
    }
    line(end-13);
    // Draw totals in the same cells as the items, leaving MRP and discount empty.
    for(const col of grid) {
        if(col.key==='name') right(col,end-4,'Total',false,8.5);
        if(col.key==='qty') right(col,end-4,field('qty',totalQty),true);
        if(col.key==='amount') right(col,end-3,field('total','₹ '+money(v.net_amount)),true,11);
    }

    const words=n=>'INR '+numberToWords(n).replace(/ Rupees Only$/, ' Only');
    if(show('words') && show('total')) {
        cell(33,end+8,390,'Amount Chargeable (in words)',false,'left',8);
        cell(33,end+20,461,words(v.net_amount),true);
    }
    cell(429,end+8,65,'E. & O.E.',false,'right',8.5,true);
    const top=end+25;
    line(top);
    if(show('summary') && heads.length) {
        const width=163/heads.length;
        cell(33,top+7,247,'Taxable',false,'right',8.5);
        cell(33,top+17,247,'Value',false,'right',8.5);
        cell(443,top+7,51,'Total',false,'center',8.5);
        cell(443,top+17,51,'Tax Amount',false,'center',8.5);
        vertical(443,top,634);
        line(top+9.4,280,443);
        line(top+19);
        heads.forEach((key,i)=>{
            const x=280+i*width;
            vertical(x,top,634);
            vertical(x+width*.38,top+9.4,634);
            cell(x,top+7,width,key==='SGST'?'SGST/UTGST':key,false,'center',8.5);
            cell(x,top+17,width*.38,'Rate',false,'center',8.5);
            cell(x+width*.38,top+17,width*.62,'Amount',false,'center',8.5);
        });
        const drawTax = ({base,percent,amounts},y,total=false)=>{
            if(total) cell(33,y,194,'Total:',true,'right',8.5);
            cell(227,y,53,field('taxable',money(base)),total,'right',8.5);
            amounts.forEach((amount,i)=>{
                const x=280+i*width;
                if(percent!=null && show('gst')) cell(x,y,width*.38,percent+'%',false,'right',8.5);
                cell(x+width*.38,y,width*.62,money(amount),total,'right',8.5);
            });
            cell(443,y,51,money(amounts.reduce((n,a)=>n+a,0)),total,'right',8.5);
        };
        summary.forEach((row,i)=>drawTax(row,top+26.5+9.4*i));
        line(624);
        drawTax({base:v.taxable_amount,amounts:posted},631.5,true);
        line(634);
        if(show('words')) {
            cell(33,646,84,'Tax Amount (in words) :',false,'left',8);
            cell(117,646,377,words(tax),true);
        }
    }
    const remarks=v.remarks||v.narration;
    if(remarks && show('remarks')) {
        cell(33,657,230,'Remarks:',false,'left',8,true);
        String(remarks).split(/\r?\n/,2).forEach((s,i)=>cell(33,667+i*9,230,s,false,'left',8.5));
    }
    if(!purchase && show('declaration')) {
        cell(33,688,230,'Declaration',false,'left',8);
        line(689,36,79);
        cell(33,697,230,'We declare that this invoice shows the actual price of',false,'left',8.5);
        cell(33,706,230,'the goods described and that all particulars are true and correct.',false,'left',8);
    }
    const branch=[field('branch',c.bank_branch),field('ifsc',c.bank_ifsc)].filter(Boolean).join(' & ');
    const bank=[['Bank Name',field('bank',c.bank_name)],['A/c No.',field('account',c.bank_account_no)],
        ['Branch & IFS Code',branch]].filter(([,value])=>value);
    if(!purchase && bank.length) {
        cell(263,677,231,"Company's Bank Details",false,'left',8.5);
        bank.forEach(([title,value],i)=>{
            cell(263,687+i*9.5,79,title,false,'left',8.5);
            cell(342,687+i*9.5,152,': '+value,true,'left',8.5);
        });
    }
    const marked=!purchase && show('sign') && show('company') && (c.invoiceMark?.signed || c.invoiceMark?.seal);
    const bottom=marked ? 770 : 758;
    doc.rect(33,end,461,bottom-end);
    line(710);
    if(show('sign')) {
        vertical(265,710,bottom);
        cell(33,718,232,purchase?"Supplier's Seal and Signature":"Customer's Seal and Signature",false,'left',8.5);
        cell(265,720,84,'Pre Authenticated by',true,'left',7);
        cell(349,720,145,'for '+seller,true,'right',8);
        cell(265,bottom-22,80,'Authorised Signatory',false,'left',7);
        cell(265,bottom-13,80,'Name :',false,'left',8);
        cell(265,bottom-4,80,'Designation :',false,'left',8);
        if(marked) addMark(doc,c,343,722,148,hidden);
        cell(363,bottom-4,131,'Issuing Signatory',false,'right',8);
    }
    if(!statusLabel && !purchase) {
        if(c.jurisdiction && show('jurisdiction')) cell(33,bottom+9,461,'SUBJECT TO '+c.jurisdiction.toUpperCase()+' JURISDICTION',false,'center',8);
        cell(33,bottom+(marked?17:23),461,'This is a Computer Generated Invoice',false,'center',8);
    }
    const pages=doc.getNumberOfPages();
    for(let i=1;i<=pages;i++) {
        doc.setPage(i);
        if(statusLabel) doc.setTextColor(230,230,230);
        if(statusLabel || pages>1) cell(33,784,461,(statusLabel?statusLabel+' | ':'')+i+' / '+pages,false,'right',7);
    }
    return doc;
}
