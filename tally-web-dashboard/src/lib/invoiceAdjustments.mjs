const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const adjustmentLabels = {
    freight: 'Freight',
    packing: 'Packing',
    discount: 'Bill Discount',
};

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

export function invoiceAdjustments(ledgerEntries, voucherType, partyName) {
    const extracted = extractVoucherAdjustments(ledgerEntries, voucherType, partyName);
    const amounts = {
        freight: extracted.freight,
        packing: extracted.packing,
        discount: extracted.discount,
    };

    return {
        rows: Object.entries(amounts)
            .map(([key, amount]) => ({ label: adjustmentLabels[key], amount: money(amount) }))
            .filter(({ amount }) => amount !== 0),
        roundOff: extracted.roundOff,
    };
}
