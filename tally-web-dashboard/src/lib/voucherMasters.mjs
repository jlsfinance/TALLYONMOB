import {masterNameKey} from './invoiceMasterFields.mjs';
import {readAllPages} from './readAllPages.mjs';

export async function loadEntryMasters(db, companyId, table) {
    if (!companyId) throw new Error('Select a company first.');
    const result = await readAllPages(() => db.from(table).select('*')
        .eq('company_id',companyId).order('name').order('id'));
    if (result.error) throw result.error;
    return result.data.filter(row => !row.is_deleted && masterNameKey(row.name));
}

const groupKey = text => masterNameKey(text).normalize('NFKC');
function category(name) {
    if (/^(sundry\s+)?(debtors?|creditors?)\b/.test(name)) return 'parties';
    if (/^(cash[- ]in[- ]hand|bank accounts?|bank od accounts?|bank occ a\/c)$/.test(name)) return 'cash';
    if (/^sales? accounts?$/.test(name)) return 'sales';
    if (/^purchases? accounts?$/.test(name)) return 'purchase';
}

export function entryGroups(ledgers, groups) {
    const parents = new Map(groups.map(g => [groupKey(g.name),groupKey(g.parent_group)]));
    const buckets = {parties:[],cash:[],sales:[],purchase:[]};
    for (const ledger of ledgers) {
        if (ledger.is_deleted || !masterNameKey(ledger.name)) continue;
        const seen = new Set();
        for (const field of [ledger.parent,ledger.parent_group,ledger.ledger_type]) {
            let name = groupKey(field);
            while (name && !seen.has(name)) {
                seen.add(name);
                name = parents.get(name);
            }
        }
        const key = Array.from(seen,category).find(Boolean);
        if (key) buckets[key].push(ledger);
    }
    return buckets;
}

const compact = text => groupKey(text).replace(/[\s.\-_/()]+/g,'');
export function searchMasters(rows, text) {
    const term = compact(text);
    if (!term) return rows;
    const exact = [], starts = [], others = [];
    for (const row of rows) {
        const name = compact(row.name);
        if (name === term) exact.push(row);
        else if (name.startsWith(term)) starts.push(row);
        else if (name.includes(term) || [row.alias,row.gstin,row.gst_number,row.tally_party_details?.gstin,row.phone,row.tally_party_details?.mailing_name,row.hsn_code]
            .some(field => field && compact(field).includes(term))) others.push(row);
    }
    return [...exact,...starts,...others];
}
