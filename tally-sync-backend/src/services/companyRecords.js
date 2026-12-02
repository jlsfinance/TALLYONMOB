const { supabase } = require('../config/supabase');

async function requireCompanyReferences(companyId, table, ids) {
    const references = [...new Set(ids.filter(id => id !== null && id !== undefined && id !== ''))];
    if (references.length === 0) return;
    if (references.some(id => typeof id !== 'string' || id.length > 128)) {
        throw new Error('Invalid related record ID');
    }
    const { data, error } = await supabase.from(table).select('id')
        .eq('company_id', companyId).in('id', references);
    if (error) throw error;
    if ((data || []).length !== references.length) throw new Error('A related record is unavailable for this company');
}

// Ignore global ID conflicts on insert. Updates must match both the ID and tenant,
// even when two requests try to insert the same ID at the same time.
async function saveCompanyRecords(table, companyId, records) {
    if (records.length === 0) return;
    if (['vouchers', 'sales', 'purchases'].includes(table)) {
        await requireCompanyReferences(companyId, 'ledgers', records.map(row => row.party_ledger_id));
    }
    if (['sales', 'purchases'].includes(table)) {
        await requireCompanyReferences(companyId, 'vouchers', records.map(row => row.voucher_id));
    }
    const scopedRecords = records.map(record => ({ ...record, company_id: companyId }));
    const { data, error } = await supabase.from(table)
        .upsert(scopedRecords, { onConflict: 'id', ignoreDuplicates: true }).select('id');
    if (error) throw error;

    const inserted = new Set((data || []).map(row => row.id));
    for (const { id, company_id, ...fields } of scopedRecords) {
        if (inserted.has(id)) continue;
        const result = await supabase.from(table).update(fields)
            .eq('company_id', companyId).eq('id', id).select('id').maybeSingle();
        if (result.error) throw result.error;
        if (!result.data) throw new Error('A record ID is unavailable for this company');
    }
}

module.exports = { saveCompanyRecords, requireCompanyReferences };
