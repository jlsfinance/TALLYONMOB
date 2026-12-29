const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export function extractVoucherAdjustments(ledgerEntries, voucherType, partyName) {
    const type = String(voucherType || '').toLowerCase();
    const addsOnDebit = type.includes('purchase') || type.includes('credit note');
    const party = String(partyName || '').trim().toLowerCase();
    const amounts = { freight: 0, packing: 0, discount: 0 };
    const ledgers = { freightLedger: '', packingLedger: '', discountLedger: '', roundOffLedger: '' };
    let roundOff = null;

    for (const entry of ledgerEntries || []) {
        const rawName = String(entry.ledger_name || '').trim();
        const name = rawName.toLowerCase();
        const amount = Number(entry.amount);
        if (!name || name === party || !Number.isFinite(amount)) continue;

        const debit = entry.is_debit;
        const signed = debit == null
            ? amount
            : ((debit === true || debit === 'true') === addsOnDebit ? 1 : -1) * Math.abs(amount);

        if (/\bround(?:[\s-]*off|ing)?\b/.test(name)) {
            roundOff = (roundOff ?? 0) + signed;
            if (!ledgers.roundOffLedger) ledgers.roundOffLedger = rawName;
        } else if (/\b(?:discounts?|disc)\b/.test(name)) {
            amounts.discount += signed;
            if (!ledgers.discountLedger) ledgers.discountLedger = rawName;
        } else if (/\b(?:freight|shipping|carriage)\b/.test(name)) {
            amounts.freight += signed;
            if (!ledgers.freightLedger) ledgers.freightLedger = rawName;
        } else if (/\b(?:packing|packaging)\b/.test(name)) {
            amounts.packing += signed;
            if (!ledgers.packingLedger) ledgers.packingLedger = rawName;
        }
    }

    return {
        freight: money(amounts.freight),
        packing: money(amounts.packing),
        discount: money(amounts.discount),
        roundOff: roundOff == null ? null : money(roundOff),
        ...ledgers,
    };
}

// Print each posted ledger separately. Editing still uses the grouped fields above.
export function invoiceAdjustments(entries, type, party, subtotal = 0, expected) {
    const {roundOff} = extractVoucherAdjustments(entries, type, party);
    if (expected != null) expected -= roundOff ?? 0;
    const addsOnDebit = /purchase|credit note/i.test(type);
    const rows = [];
    for (const entry of entries || []) {
        const label = String(entry.ledger_name || '').trim();
        const value = Number(entry.amount);
        if (!label || !value || !Number.isFinite(value) || entry.is_party_ledger === true ||
            label.toLowerCase() === String(party || '').trim().toLowerCase()) continue;
        if (/\bround(?:[\s-]*off|ing)?\b|([csi]|ut)gst|\b(?:central|state|integrated) gst|\bcess\b/i.test(label)) continue;
        const debit = entry.is_debit;
        const amount = debit == null ? value :
            ((debit === true || debit === 'true') === addsOnDebit ? 1 : -1) * Math.abs(value);
        rows.push({label, amount:money(amount)});
    }
    // Some connectors include the stock posting, others send only charges.
    const sum = rows.reduce((n,r)=>n+r.amount,0);
    if ((!/credit note|debit note/i.test(type) || subtotal) && (expected == null || money(sum) !== money(expected))) {
        const main = rows.filter(r=>/^(?:sales?|purchases?)\b/i.test(r.label));
        if (main.length && (!subtotal || money(main.reduce((n,r)=>n+r.amount,0)) === money(subtotal))) {
            return {rows:rows.filter(r=>!main.includes(r)),roundOff};
        }
        if (subtotal && money(sum-subtotal) === money(expected)) {
            const index = rows.findIndex(r=>r.amount === money(subtotal));
            if (index >= 0) rows.splice(index,1);
        }
    }
    return {rows,roundOff};
}

// Include adjustments only when supported by the posted GST or an explicit base.
export function invoiceTaxBase(items, subtotal, charges, gst, postedBase) {
    const adjusted = money(subtotal + charges);
    const rates = new Set(items.map(item=>Number(item.gst_rate)));
    const [rate] = rates;
    if (charges && rates.size === 1 && rate > 0 && gst > 0 &&
        Math.abs(money(adjusted * rate / 100) - gst) < 0.011) return adjusted;
    return Number(postedBase) > 0 ? money(Number(postedBase)) : subtotal;
}
