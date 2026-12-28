import {mrpModes,mrpValues} from './pdfMrp.mjs';
import {resolveInvoiceStyleId} from './invoiceThemes.mjs';

export const invoiceSections = [
    ['Business', {company:'Company name',address:'Address',state:'State',phone:'Phone',email:'Email',gstin:'GSTIN'}],
    ['Party', {partyAddress:'Address',partyState:'State',partyPhone:'Mobile number',partyEmail:'Email',partyGstin:'GSTIN',place:'Place of supply',ship:'Ship to'}],
    ['Items', {sno:'Serial number',name:'Item name',description:'Description',hsn:'HSN / SAC',qty:'Quantity',unit:'Unit',rate:'Rate',discount:'Discount',gst:'GST rate',cess:'Cess rate',amount:'Line amount',batch:'Batch',godown:'Godown',mfg:'Manufacturing date',expiry:'Expiry date',track:'Tracking number',order:'Order number',cost:'Cost centre'}],
    ['Amounts', {taxable:'Taxable value',cgst:'CGST',sgst:'SGST',igst:'IGST',cessTotal:'Cess amount',adjustments:'Other adjustments',round:'Round off',summary:'HSN summary',total:'Grand total',words:'Amount in words'}],
    ['References', {reference:'Reference number',terms:'Payment terms',dispatch:'Dispatch details',orders:'Order details',other:'Other references',eway:'E-way bill',irn:'IRN',ack:'Acknowledgement',irnQr:'E-invoice QR'}],
    ['Payment & footer', {notes:'Narration',bills:'Bill allocations',instruments:'Bank instruments',costs:'Cost centre allocations',bank:'Bank name',account:'Account number',ifsc:'IFSC',branch:'Branch',upi:'UPI QR',declaration:'Declaration',sign:'Signature',footer:'Syncora footer'}]
];
export const voucherSections = [
    invoiceSections[0],
    ['Party',{partyGstin:'GSTIN',partyPhone:'Mobile number',mode:'Payment mode'}],
    ['Entries',{ledger:'Ledger name',debit:'Debit',credit:'Credit',ledgerTotals:'Ledger totals',notes:'Voucher notes',bills:'Bill allocations',instruments:'Bank instruments',costs:'Cost centre allocations'}],
    ['References',{reference:'Reference number',terms:'Payment terms',dispatch:'Dispatch details',orders:'Order details',other:'Other references'}],
    ['Summary',{words:'Amount in words',total:'Amount',confirmation:'Confirmation',sign:'Signatures',footer:'Syncora footer'}]
];
export function preferenceKey(user, company, accounting) {
    return user && company ? JSON.stringify(['syncora.pdf.v1',user,company,accounting?'voucher':'invoice']) : null;
}
export function readPreferences(storage,key,legacyStyle) {
    try {
        const raw = JSON.parse(storage.getItem(key) || 'null');
        const allowed = new Set([...Object.keys(mrpModes),...[...invoiceSections,...voucherSections].flatMap(([,fields])=>Object.keys(fields))]);
        return {style:resolveInvoiceStyleId(raw?.style || legacyStyle),
            ...(typeof raw?.upiId === 'string' ? {upiId:raw.upiId} : {}),
            hidden:Array.isArray(raw?.hidden) ? raw.hidden.filter(k=>allowed.has(k)) : []};
    } catch { return {style:resolveInvoiceStyleId(legacyStyle),hidden:[]}; }
}
export function visibleReferences(pairs,show) {
    return pairs.filter(({label})=>show(label==='Reference No.'?'reference':label==='Mode / Terms'?'terms':
        /delivery|dispatch|carrier|vehicle|destination|lr \/ rr/i.test(label)?'dispatch':/order/i.test(label)?'orders':'other'));
}

// Work on copies. Hidden print fields never change the invoice, party or financial calculations.
export function printFields(source, business, visibility, details, hidden, items = []) {
    const show = key => !hidden.includes(key);
    const mask = (data, map) => {
        const copy = {...data};
        for (const [key, names] of Object.entries(map)) {
            if (!show(key)) for (const name of names.split(' ')) copy[name] = '';
        }
        return copy;
    };
    const company = mask(business,{company:'name formal_name',address:'address',state:'state',phone:'phone phone_number',
        gstin:'gstin',email:'email',bank:'bank_name',account:'bank_account bank_account_no',ifsc:'bank_ifsc',
        branch:'bank_branch',upi:'upi_id',terms:'terms invoice_terms'});
    const invoice = mask(source,{partyAddress:'party_address',partyState:'party_state',place:'place_of_supply',
        partyPhone:'party_phone',partyEmail:'party_email',partyGstin:'party_gstin',notes:'narration',
        cgst:'cgst_amount',sgst:'sgst_amount',igst:'igst_amount',cessTotal:'cess_amount',round:'round_off'});
    if (!show('adjustments')) invoice.adjustments = [];
    const ext = mask(details,{gstin:'companyGstin',partyAddress:'partyAddress partyPincode',partyState:'partyState',
        partyGstin:'partyGstin',place:'placeOfSupply',reference:'referenceNumber'});
    ext.order = mask(ext.order,{terms:'paymentTerms termsOfDelivery'});
    ext.consignee = mask(ext.consignee,{partyGstin:'gstin',partyAddress:'address country pincode',partyState:'state'});
    ext.hasConsignee &&= show('ship');
    ext.eInvoice = mask(ext.eInvoice,{irn:'irn',irnQr:'qrCode',ack:'ackNo ackDate'});
    ext.hasEInvoice &&= !!(ext.eInvoice.irn || ext.eInvoice.qrCode || ext.eInvoice.ackNo || ext.eInvoice.ackDate);
    ext.hasEwayBill &&= show('eway');
    if (!show('bills')) ext.billAllocations = [];
    if (!show('instruments')) ext.bankAllocations = [];
    ext.bankAllocations = (ext.bankAllocations || []).map(b => mask(b,{bank:'bank_name',account:'account_number',ifsc:'ifsc_code'}));
    ext.hasBankAllocations &&= show('instruments');
    ext.hasCostCentres &&= show('costs');
    const columns = {...visibility};
    const prices = mrpValues(items,hidden);
    if (prices.length) columns.mrpValues = prices;
    for (const [key,name] of Object.entries({hsn:'HSN',gst:'GST',cess:'Cess',qty:'Qty',rate:'Rate',unit:'Unit',discount:'Discount'})) {
        if (!show(key)) columns['has'+name] = false;
    }
    return {company, invoice, columns, ext, show};
}

export function pdfDefaults(value, accounting) {
    const sections = accounting ? voucherSections : invoiceSections;
    const fields = new Set(sections.flatMap(([, group]) => Object.keys(group)));
    // Store this opt-in alongside the existing per-company PDF field flags.
    if (!accounting) Object.keys(mrpModes).forEach(key => fields.add(key));
    return {
        style: resolveInvoiceStyleId(value.style),
        hidden: [...new Set((value.hidden || []).filter(field => fields.has(field)))],
    };
}

export async function fetchPdfDefaults(db, companyId) {
    const { data, error } = await db.from('company_invoice_preferences')
        .select('document_kind,style,hidden').eq('company_id', companyId);
    if (error) throw error;
    return Object.fromEntries(data.map(row => [row.document_kind, pdfDefaults(row, row.document_kind === 'voucher')]));
}

export async function savePdfDefaults(db, companyId, kind, value) {
    const row = { company_id: companyId, document_kind: kind, ...pdfDefaults(value, kind === 'voucher') };
    const { data, error } = await db.from('company_invoice_preferences')
        .upsert(row, { onConflict: 'company_id,document_kind' }).select('style,hidden').single();
    if (error) throw error;
    return pdfDefaults(data, kind === 'voucher');
}
