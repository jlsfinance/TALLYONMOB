const key = name => String(name ?? '').trim().toLowerCase();
export function availableLedgers(masters, party, account) {
    const excluded = new Set([key(party),key(account),'']);
    return masters.filter(l => !l.is_deleted && !l.dependency && !excluded.has(key(l.name)));
}

export function ledgerIssue(rows, masters, party, account) {
    const choices = availableLedgers(masters, party, account);
    for (const row of rows) {
        if (choices.filter(l=>key(l.name)===key(row.ledger_name)).length!==1)
            return 'Choose an additional ledger from this company.';
        if (!(Number(row.value)>0) || (row.amount!=null && !Number(row.amount))) return 'Enter an amount or percentage for every additional ledger.';
    }
    return '';
}

export function postedLedger(ledger_name, amount, gst_rate=0) {
    return {ledger_name, value:Math.abs(amount), mode:'amount', deduct:amount<0, gst_rate};
}

export function savedLedgers(data) {
    if (data.additional_ledgers?.length) return data.additional_ledgers;
    return ['freight','packing'].flatMap(k=>{
        const value=Number(data[k+'_amount'] ?? data[k] ?? 0);
        return value ? [postedLedger(data[k+'_ledger'] || '',value,data.charge_gst_rate || 0)] : [];
    });
}

export function priceLedgers(rows, subtotal) {
    return rows.map(row=>{
        const value=Number(row.value), rate=Number(row.gst_rate || 0);
        if (!Number.isFinite(value) || value<0 || !Number.isFinite(rate) || rate<0 || rate>100)
            throw new Error('Check the additional ledger amount and GST rate.');
        const amount=Math.round((row.mode==='percent' ? Math.round(subtotal*100)*value/100 : value*100)+1e-8)/100;
        const tax=divisor=>Math.round(amount*100*rate/divisor+1e-8)/100;
        const sign=row.deduct ? -1 : 1;
        return {...row, value, gst_rate:rate, amount:sign*amount, half:sign*tax(200), full:sign*tax(100)};
    });
}
