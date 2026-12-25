import {withInvoiceDocuments} from './voucherExtendedFields.mjs';
import {masterNameKey,stateNameFromGstin} from './invoiceMasterFields.mjs';
import {readAllPages} from './readAllPages.mjs';

const partyTypes = ['LEDGER_CREATE','PARTY_CREATE','CREATE_PARTY','CREATE_LEDGER'];
const stockTypes = ['STOCK_ITEM_CREATE','ITEM_CREATE','CREATE_STOCK_ITEM','CREATE_ITEM'];

export async function pendingMasters(db,companyId) {
    const {data,error}=await readAllPages(()=>db.from('pending_transactions')
        .select('id,transaction_type,voucher_data,status')
        .eq('company_id',companyId).in('transaction_type',[...partyTypes,...stockTypes])
        .in('status',['pending','processing','failed']).order('created_at',{ascending:false}).order('id'));
    if(error) throw error;
    return data;
}

export function pendingMaster(row) {
    const data=row.voucher_data || {};
    const party=partyTypes.includes(row.transaction_type);
    const name=party ? data.name || data.party_name || data.ledger_name : data.name || data.stock_item_name || data.item_name;
    return {...data,name,id:'pending:'+row.id,dependency:row.id,pendingStatus:row.status,
        parent:data.parent_group, current_stock:data.opening_stock || 0,
        closing_balance:(data.opening_balance_type==='CR'?-1:1)*Number(data.opening_balance || 0)};
}

export function mergeMasters(synced,queued,party) {
    const seen=new Set(synced.map(m=>masterNameKey(m.name)));
    const extra=[];
    for(const row of queued) {
        if(!(party?partyTypes:stockTypes).includes(row.transaction_type)) continue;
        const entry=pendingMaster(row);
        const name=masterNameKey(entry.name);
        if(!name || seen.has(name)) continue;
        seen.add(name);
        extra.push(entry);
    }
    return [...extra,...synced];
}

export function dependencyIds(customer,items,stock) {
    const ids=new Map(stock.map(s=>[s.id,s.dependency]));
    return [...new Set([customer?.dependency,...items.map(i=>ids.get(i.productId))].filter(Boolean))];
}

export function contactFor(customer={}) {
    const d=customer.tally_party_details || {};
    const gstin=customer.gstin || customer.gst_number || d.gstin || '';
    return {name:customer.mailing_name || d.mailing_name || customer.name || '',gstin,
        address:customer.address || d.address || '',state:customer.state || d.state || stateNameFromGstin(gstin) || '',
        country:customer.country || d.country || 'India',pincode:String(customer.pincode || d.pincode || '')};
}

export function invoiceContacts(bill,ship,same,place) {
    const delivery=same?bill:ship;
    const details={party_mailing_name:bill.name.trim(),party_address:bill.address.trim(),
        party_gstin:bill.gstin.trim().toUpperCase(),party_state:bill.state.trim(),party_country:bill.country.trim(),
        party_pincode:bill.pincode.trim(),place_of_supply:place.trim() || bill.state.trim(),
        consignee_name:delivery.name.trim(),consignee_address:delivery.address.trim(),
        consignee_state:delivery.state.trim(),consignee_country:delivery.country.trim(),
        consignee_pincode:delivery.pincode.trim(),consignee_gstin:delivery.gstin.trim().toUpperCase()};
    return {...details,country:details.party_country,tally_invoice_details:details};
}

export function saleFields({party, ledger, series, number, bill, ship, same, place}) {
    return {
        ...invoiceContacts({...bill, name:bill.name.trim() || party.trim()}, ship, same, place),
        party_ledger_name: party.trim(),
        sales_ledger: ledger,
        voucher_type: series.kind,
        voucher_type_name: series.kind,
        voucher_number_series: series.series,
        voucher_number: number.trim(),
        invoiceNumber: number.trim()
    };
}

export function sellerAddress(state,...candidates) {
    return candidates.find(value=>typeof value==='string' && value.trim() && masterNameKey(value)!==masterNameKey(state)) || '';
}

export function contactError(bill,ship,same) {
    if (!same && (!ship.name.trim() || !ship.address.trim() || !ship.state.trim()))
        return 'Enter the delivery name, address and state.';
    for (const entry of same?[bill]:[bill,ship]) {
        if (entry.gstin.trim() && !/^[0-9]{2}[A-Z0-9]{13}$/.test(entry.gstin.trim().toUpperCase()))
            return 'Check the 15-character GSTIN.';
        if (entry.country.trim().toLowerCase()==='india' && entry.pincode.trim() && !/^[0-9]{6}$/.test(entry.pincode.trim()))
            return 'Enter a six-digit PIN code.';
    }
    return '';
}

// Both forms must reserve numbers under the same company lock, including custom Sales types.
import {saleIssue} from './saleChecks.mjs';
export async function queueSale(db,company,invoice,series) {
    const issue=saleIssue(invoice);
    if(issue) return issue;
    const {error}=await db.rpc('queue_series_invoice',{p_company:company,p_invoice:withInvoiceDocuments(invoice)});
    if(error?.code==='23503') return 'A pending party or item was removed. Refresh and select it again.';
    if(error?.code==='23505' || error?.code==='22023') {
        series.reload();
        return 'Number or series unavailable. Check the refreshed suggestion before saving.';
    }
    return error?'Could not queue this sale. Refresh and try again.':'';
}
