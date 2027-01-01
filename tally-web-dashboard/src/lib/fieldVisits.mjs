export function orderTotal(lines) {
    return lines.reduce((total,line)=>{
        const amount=Math.round(Number(line.qty)*Number(line.price)*100);
        if(!line.item.trim() || !(Number(line.qty)>0) || !String(line.price).trim() ||
            Number(line.price)<0 || !Number.isSafeInteger(total+amount)) throw Error('Enter item, quantity and rate.');
        return total+amount;
    },0)/100;
}

export function visitReport(visits,company) {
    const rows=[['Company','Party','Check-in UTC','Check-out UTC','Arrival GPS','Departure GPS','Notes','Item','Quantity','Rate INR','Line amount INR']];
    for(const visit of visits) {
        for(const line of visit.lines.length ? visit.lines : [null]) {
            rows.push([company,visit.party,visit.start,visit.end,visit.arrival,visit.departure,visit.notes,
                line?.item,line?.qty,line?.price,line ? orderTotal([line]).toFixed(2) : '']);
        }
    }
    function escapeCell(value) {
        const text=String(value??'').replace(/[\r\n\t]+/g,' ');
        return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"';
    }
    return rows.map(row=>row.map(escapeCell).join(',')).join('\r\n');
}
