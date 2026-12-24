import {voucherFamilies, loadFamilies} from './voucherFamilies.mjs';
import { reportPages } from './inactiveReports.mjs';
import { masterNameKey as key } from './invoiceMasterFields.mjs';

export function tradeTypes(types, family) {
    const typesByName = voucherFamilies(types);
    return [...new Set([family, ...types.map(t => t.name).filter(n => typesByName.family(n) === family)])];
}

export async function loadTrade(db,cid,from,to,family,lines=false,masters=null) {
    const types = masters || await loadFamilies(db,cid);
    const names = types.names(family);
    return reportPages(first => {
        const columns = 'id,voucher_number,voucher_date,voucher_type,party_name,party_ledger_name,total_amount,grand_total,amount'
            + (lines ? ',voucher_stock_entries(stock_item_name,quantity,unit,amount)' : '');
        let q = db.from('vouchers').select(columns,first?{count:'exact'}:{})
            .eq('company_id',cid).in('voucher_type',names).not('is_deleted','is',true)
            .not('is_optional','is',true).not('is_cancelled','is',true)
            .gte('voucher_date',from).lte('voucher_date',to).order('id');
        if (lines) q = q.eq('voucher_stock_entries.company_id',cid).not('voucher_stock_entries.is_deleted','is',true);
        return q;
    });
}

export function tradeReport(rows, report, ledgers=[]) {
    const groups = new Map(ledgers.map(l => [key(l.name),l.parent || l.parent_group || 'Unmapped']));
    const result = new Map();
    const byItem = report.startsWith('items-') || report === 'sales-item';
    const byMonth = report === 'sales-month';
    const byBill = report === 'sales-bills';
    const displayMonth = new Intl.DateTimeFormat('en-IN',{month:'short',year:'numeric',timeZone:'UTC'});
    function add(id,label,amount,count,extra={}) {
        const r = result.get(id) || {label,value:0,count:0,...extra};
        r.value += Math.round(Math.abs(Number(amount) || 0)*100);
        r.count += count;
        result.set(id,r);
    }
    for (const row of rows) {
        if (row.is_deleted || row.is_cancelled || row.is_optional) continue;
        if (byItem) {
            for (const item of row.voucher_stock_entries) {
                if (item.is_deleted) continue;
                const name = item.stock_item_name?.trim() || 'Unnamed';
                const unit = item.unit?.trim() || '';
                add(JSON.stringify([key(name),key(unit)]),name + (unit ? ' ('+unit+')' : ''),item.amount,Math.abs(Number(item.quantity)||0),{unit});
            }
            continue;
        }
        const party = row.party_name?.trim() || row.party_ledger_name?.trim() || 'Unspecified';
        const value = Number(row.grand_total) || Number(row.total_amount) || row.amount;
        if (byBill) add(row.id,row.voucher_number || '-',value,1,{sub:party,date:row.voucher_date});
        else if (byMonth) {
            const date = row.voucher_date.slice(0,7);
            add(date,displayMonth.format(new Date(date+'-01T00:00:00Z')),value,1,{date});
        } else {
            const label = report === 'sales-lg' ? groups.get(key(party)) || 'Unmapped'
                : report === 'sales-vtype' ? row.voucher_type : party;
            add(key(label),label,value,1);
        }
    }
    const list = [...result.values()].map(r=>({...r,value:r.value/100,count:Number(r.count.toFixed(6))}));
    list.sort((a,b)=>byMonth ? a.date.localeCompare(b.date) : byBill ? b.date.localeCompare(a.date)
        : (report.endsWith('-qty') ? b.count-a.count : b.value-a.value) || a.label.localeCompare(b.label));
    return report.startsWith('top-') ? list.slice(0,50) : list;
}
