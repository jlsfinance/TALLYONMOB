import {masterNameKey as key} from './invoiceMasterFields.mjs';
import {readAllPages} from './readAllPages.mjs';

const families = ['Sales','Purchase','Receipt','Payment','Credit Note','Debit Note','Journal','Contra'];
const aliases = new Map();
for (const family of families) {
    aliases.set(key(family), family);
    aliases.set(key(family + ' Voucher'), family);
    if (['Sales','Purchase'].includes(family)) aliases.set(key(family + ' Invoice'), family);
}

// Resolve only the current company's masters. A custom label can mean different things
// in different books. Keep the original voucher_type for display, edits and exports.
export function voucherFamilies(types) {
    const parents = new Map(types.map(t => [key(t.name), key(t.parent)]));
    const resolved = new Map();
    function family(name) {
        const start = key(name);
        if (resolved.has(start)) return resolved.get(start);
        const seen = new Set();
        let current = start;
        while (current && !seen.has(current)) {
            seen.add(current);
            const next = parents.get(current);
            if (!next || next === current || families.some(f => key(f) === current)) {
                const result = aliases.get(current) || name;
                resolved.set(start, result);
                return result;
            }
            current = next;
        }
        return name;
    }
    function names(...requested) {
        const candidates = types.map(t => t.name);
        for (const f of requested.filter(name => families.includes(name))) {
            candidates.push(f+' Voucher');
            if (f === 'Sales' || f === 'Purchase') candidates.push(f+' Invoice');
        }
        return [...new Set([...requested, ...candidates.filter(n => n && requested.includes(family(n)))])];
    }
    const classify = row => ({...row, voucher_family:family(row.voucher_type)});
    return {family, names, classify};
}

export async function loadFamilies(db, companyId) {
    const {data,error} = await readAllPages(() => db.from('voucher_types')
        .select('name,parent').eq('company_id',companyId).order('id'));
    if (error) throw error;
    return voucherFamilies(data);
}

export function familyOf(row) {
    return row.voucher_family || aliases.get(key(row.voucher_type)) || row.voucher_type;
}

export function postedVoucher(row) {
    return !row.is_cancelled && !row.is_optional && !row.is_deleted &&
        !['pending','processing','failed'].includes(row.sync_status);
}
