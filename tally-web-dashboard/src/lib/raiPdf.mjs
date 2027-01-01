import { jsPDF } from 'jspdf';

const keys = 'HSNACS GSTRATE DESIGNCODE SIZEINCM QTYINPIECES RATE DISCOUNT NETRATE TAXABLEVALUE'.split(' ');
const money = n => (n/100).toFixed(2);
function check(ok) {
    if (!ok) throw Error('Invalid or incomplete RAI report');
}
function number(text, percent=false) {
    const value=percent ? text.replace(/\s*%$/, '') : text;
    check(/^\d{1,7}(?:\.\d{1,2})?$/.test(value));
    const n=Math.round(Number(value)*100);
    check(!percent || n<=10000);
    return n;
}
export function parseRai(text) {
    check(text.length<2000000 && !/<!DOCTYPE|<!ENTITY/i.test(text));
    const root=new DOMParser().parseFromString(text,'application/xml').documentElement;
    check(root.nodeName==='ENVELOPE');
    const fields=Array.from(root.childNodes).filter(node=>node.nodeType===1);
    check(fields.length>0 && fields.length%9===0 && fields.length<=9000);
    const rows=[];
    for(let i=0;i<fields.length;i+=9){
        const values=keys.map((key,j)=>{
            const node=fields[i+j], value=node.textContent.trim();
            check(node.nodeName==='RAI_'+key && !node.firstElementChild && value && /^[ -~]+$/.test(value));
            return value;
        });
        const [hsn,g,design,size,q,r,d,n,v]=values;
        const qty=number(q), rate=number(r), discount=number(d,true), net=number(n), amount=number(v), gst=number(g,true);
        check(/^\d{4,8}$/.test(hsn) && qty>0 && Number.isSafeInteger(net*qty) &&
              Math.round(rate*(10000-discount)/10000)===net && Math.round(net*qty/100)===amount);
        rows.push({hsn,gst,qty,amount,cells:[hsn,gst/100+'%',design,size,money(qty),money(rate),discount/100+'%',money(net),money(amount)]});
    }
    return rows;
}

export function raiPdf(rows){
    const doc=new jsPDF({unit:'pt',format:'a4'});
    const xs=[22,74,113,245,295,345,395,434,485,573];
    doc.setLineWidth(.45);
    function cell(l,r,y,t,bold=false,align='center',font=9){
        doc.setFont('helvetica',bold?'bold':'normal').setFontSize(font);
        const scaled=Math.min(font,font*(r-l-6)/doc.getTextWidth(t));
        check(scaled>=6);
        doc.setFontSize(scaled).text(t,align==='right'?r-3:(l+r)/2,y,{align});
    }
    function line(y,values,bold=false){
        values.forEach((v,i)=>cell(xs[i],xs[i+1],y,v,bold,i<4||bold?'center':'right'));
    }
    const groups=new Map();
    let total=0,qty=0,tax=0;
    for(const row of rows){
        total+=row.amount;qty+=row.qty;
        const key=row.hsn+' / '+row.gst/100+'%';
        const [base,subtotal]=groups.get(key) || [0,0];
        const part=Math.round(row.amount*row.gst/10000);
        tax+=part;
        groups.set(key,[base+row.amount,subtotal+part]);
    }
    const lines=[...groups];
    const pages=Math.max(Math.ceil(rows.length/26),Math.ceil(lines.length/6));
    for(let page=0;page<pages;page++){
        if(page)doc.addPage();
        doc.rect(22,25,551,780);
        cell(22,573,38,'Tax Invoice    /    PREVIEW ONLY',true);
        doc.line(22,44,573,44);
        cell(22,573,72,'GARMENT SALES',true,'center',20);
        cell(22,573,94,'RAI XML   /   Seller details unavailable');
        doc.rect(512,51,54,54);
        cell(512,566,80,'QR unavailable',false,'center',7);
        doc.line(22,115,573,115).line(313,115,313,254).line(22,190,313,190);
        for(const [label,y] of [['Billed To',129],['Address',145],['GST No.',161],['State Code',177],['Ship To',204],['Address',220],['GST No.',237]]){
            cell(22,83,y,label,true);cell(83,313,y,'-');
        }
        doc.line(83,115,83,254);
        ['Invoice No.','Date','Transport','Through','No. of bales','E-way bill','IRN','ACK No.','ACK Date'].forEach((key,j)=>{
            const y=115+15.45*j;
            if(j)doc.line(313,y,573,y);
            doc.setFont('helvetica','bold').setFontSize(8).text(key,318,y+10);
            doc.text('-',428,y+10);
        });
        doc.setFillColor(237,239,241).rect(22,254,551,18,'F');
        [254,272,587,604,663,682,764].forEach(y=>doc.line(22,y,573,y));
        xs.slice(1,-1).forEach(x=>doc.line(x,254,x,604));
        line(266,['HSN Code','GST Rate','Design No','Size in cm','Qty In Pcs','Rate','Discount','Net Rate','Taxable Value'],true);
        rows.slice(page*26,page*26+26).forEach((row,i)=>line(284+i*11.8,row.cells));
        if(page===pages-1){
            line(599,['Total','','','',money(qty),'','','',money(total)],true);
            doc.line(335,604,335,663);
            cell(22,335,616,'Payment terms   /   -',true);
            cell(22,335,631,'Bank   /   -                    IFSC   /   -');
            cell(22,335,653,'GSTIN   /   -',true);
            doc.line(22,620,335,620).line(22,641,573,641);
            ['Taxable value','GST (line estimate)','Before round-off'].forEach((t,i)=>{
                const y=[616,631,654][i];
                cell(335,455,y,t,true);
                cell(455,573,y,money([total,tax,total+tax][i]),true,'right');
            });
        }else cell(22,573,630,'Continued on next page');
        [315,455].forEach(x=>doc.line(x,663,x,764));
        cell(22,315,676,'HSN / GST rate',true);
        cell(315,455,676,'Taxable value',true);
        cell(455,573,676,'GST',true);
        lines.slice(page*6,page*6+6).forEach(([k,[v,t]],i)=>{
            const y=694+12*i;
            cell(22,315,y,k);cell(315,455,y,money(v),false,'right');cell(455,573,y,money(t),false,'right');
        });
        doc.line(358,764,358,805);
        cell(22,358,780,'RAI XML PDF    /    '+(page+1)+' of '+pages+'    /    Not valid for payment',true);
        cell(22,358,794,'Dashes indicate fields not supplied in the XML report.');
        cell(358,573,798,'Authorised Signatory',true);
    }
    return doc;
}
