export function seriesSuffix(row) {
    return row.next_number?.slice(row.prefix.length).replace(/^\d+/,'') || '';
}

export function invoiceSeriesKey(row) {
    return JSON.stringify([row.kind, row.series, row.prefix, seriesSuffix(row)]);
}

// A customer's history is only a suggestion. Never infer type from GSTIN.
export function recommendSeries(options) {
    if (options.length === 1) return options[0];
    const recent = options.filter(row => row.party_last)
        .sort((a,b) => b.party_last.localeCompare(a.party_last));
    return recent.length && recent[0].party_last !== recent[1]?.party_last ? recent[0] : null;
}

export function invoiceNumberError(row, number) {
    if (!row) return 'Choose an invoice type first.';
    if (!/^[a-zA-Z0-9/-]{1,16}$/.test(number)) return 'Use 1–16 letters, digits, / or - for the invoice number.';
    const tail=seriesSuffix(row);
    if (row.next_number && (!number.startsWith(row.prefix) || !number.endsWith(tail) ||
        !/^\d+$/.test(number.slice(row.prefix.length,number.length-tail.length))))
        return 'Keep the selected series format and edit only the running number.';
    return '';
}
