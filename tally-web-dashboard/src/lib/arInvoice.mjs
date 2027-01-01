import {createInvoicePdf} from './invoicePdfDocument.mjs';
import fonts from './invoiceFonts/fonts.mjs';
import {addMark} from './invoiceMarks.mjs';
import {formatShortDate} from './tallyDetails.mjs';
import QRCode from 'qrcode';

const piece = r => /^(?:pcs?|pieces?)$/i.test(String(r.unit || "").trim());
const nameOf = r => String(r.stock_item_name || r.item_name || r.description || "").trim();
const designOf = r => nameOf(r).match(/\bdesign\s+(?:no\.?\s*)?([a-z]*\s*-?\s*\d[\w/-]*)$/i)?.[1]?.trim();
// Legacy garment bills can have only a design number in the item name.
// Keep ordinary Classic bills on their existing layout.
export function usesArLayout(items) {
    return items.length > 0 && items.every(r => piece(r) && (
        (r.raw_data?.print_format === "rai-v1" && r.raw_data.print_design) ||
        (/\b(?:frock|dress|shirt|kurti|garment|apparel|trouser|jeans|saree|kidswear)\b/i.test(nameOf(r)) && designOf(r))
    ));
}

const money = n=>Number(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const join=(...parts)=>parts.filter(Boolean).join('   ');
const date=d=>d ? formatShortDate(d).replace(/ (\w+) \d\d(\d\d)$/, '-$1-$2') : '';
const sum=rows=>rows.reduce((n,r)=>n+Number(r.amount),0);
const cents=n=>Math.round(Number(n)*100);

// Only use a grouped tax breakdown when it reconciles with the posted tax.
export function arInvoice(v,c,rows,hidden,status,purchase){
    if (!rows.length || !rows.every(r => piece(r) && r.quantity > 0 && Number.isFinite(r.amount))) return null;
    const doc=createInvoicePdf('a4','pt');
    for(const style of ['Regular','Bold']){
        const fn=style+'.ttf';
        doc.addFileToVFS(fn,fonts[style]);
        doc.addFont(fn,'AR',style==='Regular'?'normal':'bold');
    }
    doc.setProperties({title:'AR - '+v.invoice_number});
    const show=k=>!hidden.includes(k);
    const field=(k,t)=>show(k)?t:'';
    const cell=(x,r,y,t,b=false,align='left',size=8.4)=>{
        if(t==null||t==='')return;
        const s=String(t).replace(/\s+/g,' ').trim();
        doc.setFont('AR',b?'bold':'normal').setFontSize(size);
        doc.setFontSize(Math.min(size,size*(r-x-5)/Math.max(1,doc.getTextWidth(s))));
        doc.text(s,align==='center'?(x+r)/2:align==='right'?r-2.5:x+2.5,y,{align});
    };
    const h=(y,l=26,r=567)=>doc.line(l,y,r,y);
    const vert=(x,y,end)=>doc.line(x,y,x,end);
    const base=sum(rows), tax=['igst','cgst','sgst'].filter(k=>Number(v[k+'_amount']));
    const total=Number(v.net_amount), round=Number(v.round_off||0);
    const posted=tax.reduce((n,k)=>n+Number(v[k+'_amount']),0);
    if(tax.length>2 || !Number.isFinite(total)||cents(base+posted+round)!==cents(total)||v.adjustments?.length||Number(v.cess_amount))return null;
    // A posted invoice tax is not evidence of any individual missing rate.
    const rateLabel = rate => rate > 0 || (!posted && rate === 0) ? rate+" %" : "";
    rows=rows.map(r=>{
        const data=r.raw_data?.print_format==="rai-v1" ? r.raw_data : {};
        const net=Number(data.print_net_rate);
        const matches=Number.isFinite(net) && Math.abs(net*r.quantity-r.amount)<0.0051;
        return {...r,design:data.print_design || designOf(r) || nameOf(r),size:data.print_size_cm || "",
            netRate:matches ? net : r.amount/r.quantity};
    });
    const groups=new Map();
    for(const row of rows){
        const key=[row.hsn_code,row.gst_rate].join('|');
        if(!groups.has(key))groups.set(key,{hsn:row.hsn_code,rate:row.gst_rate,amount:0});
        groups.get(key).amount+=row.amount;
    }
    const summary=[...groups.values()];
    const split=summary.length<=3 && tax.every(k=>show(k)) && (summary.length===1 || cents(posted)===summary.reduce((n,r)=>n+cents(r.amount*r.rate/100),0));
    const cols=[26,77,116,247,297,347,397,436,486,567];
    const line=(y,values,bold=false)=>values.forEach((t,i)=>cell(cols[i],cols[i+1],y,t,bold,i<4||bold?'center':'right',8.5));
    const buyer=v.party_mailing_name||v.party_ledger_name;
    const seller=field('company',c.name);
    const pages=Math.ceil(rows.length/26);
    const qr=field('irnQr',v.irn_qr_code);
    const matrix=show('irn') && hidden.length===0 && qr && typeof qr==='string' && !qr.startsWith('data:') && new TextEncoder().encode(qr).length<=2953 ? QRCode.create(qr,{errorCorrectionLevel:'L'}).modules:null;
    for(let p=0;p<pages;p++){
        if(p)doc.addPage();
        doc.setLineWidth(.45).setDrawColor(146).rect(26,17,541,809);
        [32,48,126,208,275,292,615,628,690,740].forEach(y=>h(y));
        cell(26,567,28,field('other',c.invoice_header || c.tagline),false,'center');
        cell(26,567,44,purchase?'Purchase Voucher':'Tax Invoice',true,'center',11);
        cell(26,566,43,status|| (pages>1?(p+1)+' / '+pages:''),true,'right',7);
        cell(98,493,76,seller,true,'center',24);
        cell(98,493,94,field('address',c.address),false,'center',9);
        cell(98,493,107,join(field('email',c.email),field('phone',c.phone)),false,'center');
        if(show('company') && /^data:image\/(png|jpeg);base64,/.test(c.logo_url||'')){
            const logo=doc.getImageProperties(c.logo_url), scale=Math.min(62/logo.width,54/logo.height);
            doc.addImage(c.logo_url,logo.fileType,30,58,logo.width*scale,logo.height*scale);
        }
        if(matrix){
            const d=59/matrix.size;
            doc.setFillColor(0);
            for(let i=0;i<matrix.size;i++)for(let j=0;j<matrix.size;j++)
                if(matrix.get(i,j))doc.rect(502+j*d,57+i*d,d,d,'F');
        }
        vert(76,126,275);vert(338,126,208);vert(369,208,275);
        function party(y,right,label,name,address,gstin,state){
            cell(26,76,y,label);cell(76,right,y,name,true,'left',9);
            cell(26,76,y+12,'Address');
            doc.setFont('AR','normal').setFontSize(8);
            const lines=doc.splitTextToSize(String(field('partyAddress',address)||''),right-84);
            lines.slice(0,2).forEach((l,i)=>cell(76,right,y+12+i*10,i?lines.slice(1).join(' '):l));
            cell(26,76,y+36,'GST No.');cell(76,right,y+36,field('partyGstin',gstin));
            cell(26,76,y+47,'State');cell(76,right,y+47,field('partyState',state));
        }
        party(139,338,'Billed To',buyer,v.party_address,v.party_gstin,v.party_state);
        const separate=v.consignee_name && !purchase;
        if(show('ship'))party(220,369,'Ship To',separate?v.consignee_name:buyer,separate?v.consignee_address:v.party_address,separate?v.consignee_gstin:v.party_gstin,separate?v.consignee_state:v.party_state);
        [['INVOICE NO',v.invoice_number],['DATE',date(v.invoice_date)],['TRANSPORT',field('dispatch',v.transporter_name||v.carrier_name)],['THROUGH',field('dispatch',v.dispatch_through)],['NO OF BALES',field('dispatch',v.no_of_bales)],['EWAY',field('eway',v.eway_bill_number)]].forEach(([k,t],i)=>{
            const y=126+i*13.65;if(i)h(y,338);cell(338,425,y+10,k);cell(425,567,y+10,t,i===0);
        });
        cell(369,416,220,'IRN');
        (String(field('irn',v.irn||'')).match(/.{1,26}/g)||[]).slice(0,3).forEach((s,i)=>cell(416,567,220+10*i,s));
        h(247,369);h(260,369);
        cell(369,424,257,'ACK');cell(424,567,257,field('ack',v.irn_ack_no));
        cell(369,424,271,'ACK Date');cell(424,567,271,field('ack',date(v.irn_ack_date)));
        cols.slice(1,-1).forEach(x=>vert(x,275,628));
        line(287,['HSN Code','GST Rate','Design No','Size in cm','Qty In Pcs','Rate','Discount','Net Rate','Taxable Value'],true);
        rows.slice(p*26,p*26+26).forEach((r,i)=>line(303+i*12,[
            field('hsn',r.hsn_code),field('gst',rateLabel(r.gst_rate)),field('name',r.design),
            field('description',r.size),field('qty',money(r.quantity)),field('rate',r.rate!=null ? money(r.rate) : ''),
            field('discount',Number(r.discount_percent)>0 ? money(r.discount_percent)+' %' : ''),show('rate')&&show('discount')?money(r.netRate):'',field('amount',money(r.amount))]));
        if(p+1<pages){cell(26,567,625,'Continued on next page',true,'right');continue;}
        line(625,['TOTAL','','','',field('qty',money(rows.reduce((n,r)=>n+r.quantity,0))),'','','',field('taxable',money(base))],true);
        vert(359,628,690);h(644,26,359);h(674);
        cell(26,359,639,field('terms',v.payment_terms||v.paymentMode),true,'center');
        cell(26,359,656,join(field('bank',c.bank_name),field('account',c.bank_account_no)),false,'center');
        cell(26,359,668,join(field('ifsc',c.bank_ifsc),field('branch',c.bank_branch)),false,'center');
        cell(26,359,686,field('gstin',c.gstin?'GSTIN  '+c.gstin:''),true,'center',10);
        [['Total Amount Before Tax','taxable',base],...tax.map(k=>[k.toUpperCase(),k,v[k+'_amount']]),['ROUND OFF','round',round]].forEach(([label,key,val],i)=>{
            if(show(key)){cell(359,490,638+i*10,label,i===0);cell(490,567,638+i*10,money(val),i===0,'right');}
        });
        cell(359,490,686,'INVOICE TOTAL',true);cell(490,567,686,field('total',money(total)),true,'right',10);
        if(show('summary')){
            [390,439,472,519].forEach(x=>vert(x,690,740));h(704);h(730);
            const detail=(y,values,bold)=>values.forEach((val,i)=>cell([26,390,439,472,519][i],[390,439,472,519,567][i],y,val,bold,i?'right':'left',7.7));
            detail(700,['HSN/SAC','Taxable','Rate',tax.join('+').toUpperCase(),'Total Tax'],true);
            if(split)summary.forEach((g,i)=>detail(712+i*8,[field('hsn',g.hsn),field('taxable',money(g.amount)),field('gst',rateLabel(g.rate)),money(summary.length===1?posted:g.amount*g.rate/100),money(summary.length===1?posted:g.amount*g.rate/100)]));
            detail(738,['Total',field('taxable',money(base)),'','',tax.every(k=>show(k))?money(posted):''],true);
        }
        vert(409,740,826);
        if(show('declaration')){
            cell(26,409,753,'Declaration',true);
            doc.setFont('AR','normal').setFontSize(8);
            doc.splitTextToSize(String(c.declaration||v.declaration||''),373).slice(0,6).forEach((s,i)=>cell(26,409,764+10*i,s));
        }
        if(show('sign')){
            cell(409,567,753,seller?'FOR '+seller:'',true,'center',9);
            if(!purchase)addMark(doc,c,416,768,143,hidden);
            cell(409,567,821,'Authorised Signatory',true,'right');
        }
    }
    return doc;
}
