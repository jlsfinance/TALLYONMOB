import {extractVoucherAdjustments} from './invoiceAdjustments.mjs';

// Only infer a rule from posted, non-zero adjustments. Whole totals alone
// cannot distinguish an exact price from a rounded one.
export function inferRounding(bills, entries, family) {
    const byId = new Map();
    for (const entry of entries) {
        if (!byId.has(entry.voucher_id)) byId.set(entry.voucher_id, []);
        byId.get(entry.voucher_id).push(entry);
    }
    const examples = [];
    let fractional = 0;
    for (const bill of bills) {
        const total = Math.abs(Number(bill.total_amount || bill.grand_total));
        if (!total) continue;
        if (!Number.isInteger(total)) { fractional++; continue; }
        const {roundOff,roundOffLedger} = extractVoucherAdjustments(byId.get(bill.id), family, bill.party_name);
        if (!roundOff || Math.abs(roundOff)>=1) continue;
        examples.push({ledger:roundOffLedger, delta:Math.round(roundOff*100)});
    }
    if (examples.length < 3 || fractional > examples.length / 4) return null;
    const ledger = examples[0].ledger;
    if (!examples.every(e=>e.ledger===ledger)) return null;
    if (examples.every(e=>Math.abs(e.delta)<=50)) return {ledger,mode:'nearest'};
    if (examples.every(e=>e.delta>0)) return {ledger,mode:'up'};
    if (examples.every(e=>e.delta<0)) return {ledger,mode:'down'};
    return null;
}

export async function companyRounding(db, company, kind, family, signal) {
    const bills = await db.from('vouchers').select('id,total_amount,grand_total,party_name')
        .eq('company_id',company).eq('voucher_type',kind).eq('is_deleted',false)
        .not('is_optional','is',true).not('is_cancelled','is',true)
        .order('voucher_date',{ascending:false}).order('id',{ascending:false}).limit(60).abortSignal(signal);
    if (bills.error) throw bills.error;
    if (!bills.data?.length) return null;
    const entries = await db.from('voucher_ledger_entries').select('voucher_id,ledger_name,amount,is_debit')
        .in('voucher_id',bills.data.map(b=>b.id)).eq('is_deleted',false)
        .ilike('ledger_name','%round%').abortSignal(signal);
    if (entries.error) throw entries.error;
    return inferRounding(bills.data, entries.data || [], family);
}
