const text = (value) => {
    if (value == null) return '';
    const trimmed = String(value).trim();
    return trimmed;
};

const firstNonEmpty = (...values) => {
    for (const v of values) {
        const s = text(v);
        if (s) return s;
    }
    return '';
};

const numOrNull = (value) => {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n !== 0 ? n : null;
};

export function formatShortDate(isoOrRaw) {
    const s = text(isoOrRaw);
    if (!s) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (!m) return s;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mon = months[Number(m[2]) - 1] || m[2];
    return `${m[3]} ${mon} ${m[1]}`;
}

export function extractPartyDetails(ledger) {
    const l = ledger || {};
    const d = (l.tally_party_details && typeof l.tally_party_details === 'object') ? l.tally_party_details : {};

    const creditPeriodDays = numOrNull(l.credit_period ?? d.credit_period_days);
    const creditPeriodText = firstNonEmpty(
        d.credit_period_text,
        creditPeriodDays != null ? `${creditPeriodDays} Days` : ''
    );
    const creditLimit = numOrNull(l.credit_limit ?? d.credit_limit);

    const bank = {
        name: firstNonEmpty(d.bank_name),
        accountNumber: firstNonEmpty(d.bank_account_number),
        ifsc: firstNonEmpty(d.bank_ifsc),
        favouring: firstNonEmpty(d.bank_favouring),
    };
    const hasBankDetails = Boolean(bank.name || bank.accountNumber || bank.ifsc || bank.favouring);

    return {
        mailingName: firstNonEmpty(d.mailing_name),
        alias: firstNonEmpty(l.alias, d.alias),
        contactPerson: firstNonEmpty(d.contact_person),
        mobilePhone: firstNonEmpty(d.mobile_phone, l.phone),
        landlinePhone: firstNonEmpty(d.landline_phone),
        fax: firstNonEmpty(d.fax),
        email: firstNonEmpty(l.email, d.email),
        emailCc: firstNonEmpty(d.email_cc),
        website: firstNonEmpty(d.website),
        gstin: firstNonEmpty(l.gstin, d.gstin),
        gstRegType: firstNonEmpty(d.gst_registration_type),
        pan: firstNonEmpty(l.pan, d.pan),
        address: firstNonEmpty(l.address, d.address),
        state: firstNonEmpty(l.state, d.state),
        country: firstNonEmpty(d.country),
        pincode: firstNonEmpty(d.pincode),
        isBillwiseOn: firstNonEmpty(d.is_billwise_on),
        creditPeriodDays,
        creditPeriodText,
        creditLimit,
        description: firstNonEmpty(d.description),
        notes: firstNonEmpty(d.notes),
        bank,
        hasBankDetails,
    };
}

export function extractVoucherExtendedDetails(voucher, partyLedger = null) {
    const v = voucher || {};
    const d = (v.tally_invoice_details && typeof v.tally_invoice_details === 'object') ? v.tally_invoice_details : {};
    const party = extractPartyDetails(partyLedger);

    const referenceNumber = firstNonEmpty(v.reference_number, d.reference_number);
    const referenceDate = firstNonEmpty(v.reference_date, d.reference_date);

    const consignee = {
        name: firstNonEmpty(d.consignee_name),
        address: firstNonEmpty(d.consignee_address),
        gstin: firstNonEmpty(d.consignee_gstin),
        state: firstNonEmpty(d.consignee_state),
        country: firstNonEmpty(d.consignee_country),
        pincode: firstNonEmpty(d.consignee_pincode),
    };
    const hasConsignee = Boolean(
        consignee.name || consignee.address || consignee.gstin || consignee.state || consignee.pincode
    );

    const dispatch = {
        deliveryNote: firstNonEmpty(d.delivery_note, v.delivery_note),
        deliveryNoteDate: firstNonEmpty(d.delivery_note_date),
        dispatchDocNo: firstNonEmpty(d.dispatch_doc_no),
        dispatchThrough: firstNonEmpty(d.dispatch_through, v.transport_mode),
        destination: firstNonEmpty(d.destination),
        carrierName: firstNonEmpty(d.carrier_name, v.transporter_name),
        lrNumber: firstNonEmpty(v.lr_number, d.lr_number, d.eway_doc_no),
        lrDate: firstNonEmpty(d.lr_date),
        vehicleNumber: firstNonEmpty(v.vehicle_number, d.vehicle_number, d.eway_vehicle_number),
    };
    const hasDispatch = Boolean(
        dispatch.deliveryNote || dispatch.dispatchDocNo || dispatch.dispatchThrough
        || dispatch.destination || dispatch.carrierName || dispatch.lrNumber || dispatch.vehicleNumber
    );

    const order = {
        buyersOrderNumber: firstNonEmpty(d.buyers_order_number),
        buyersOrderDate: firstNonEmpty(d.buyers_order_date),
        paymentTerms: firstNonEmpty(d.payment_terms),
        otherReferences: firstNonEmpty(d.other_references),
        termsOfDelivery: firstNonEmpty(d.terms_of_delivery),
    };
    const hasOrder = Boolean(
        order.buyersOrderNumber || order.paymentTerms || order.otherReferences || order.termsOfDelivery
    );

    const ewayBill = {
        billNumber: firstNonEmpty(v.eway_bill_number, d.eway_bill_number),
        billDate: firstNonEmpty(d.eway_bill_date),
        docType: firstNonEmpty(d.eway_doc_type),
        subType: firstNonEmpty(d.eway_sub_type),
        distanceKm: firstNonEmpty(d.eway_distance_km),
        transportMode: firstNonEmpty(d.eway_transport_mode, v.transport_mode),
        transporterName: firstNonEmpty(d.eway_transporter_name, v.transporter_name),
        transporterId: firstNonEmpty(v.transporter_gstin, d.eway_transporter_id),
        docNo: firstNonEmpty(d.eway_doc_no, v.lr_number),
        vehicleNumber: firstNonEmpty(d.eway_vehicle_number, v.vehicle_number),
        vehicleType: firstNonEmpty(d.eway_vehicle_type),
        consignorPlace: firstNonEmpty(d.eway_consignor_place),
        consignorPincode: firstNonEmpty(d.eway_consignor_pincode),
        consigneePlace: firstNonEmpty(d.eway_consignee_place),
        consigneePincode: firstNonEmpty(d.eway_consignee_pincode),
    };
    const hasEwayBill = Boolean(ewayBill.billNumber || ewayBill.transporterId || ewayBill.distanceKm);

    const eInvoice = {
        irn: firstNonEmpty(v.irn, d.irn),
        ackNo: firstNonEmpty(v.irn_ack_no, d.irn_ack_no),
        ackDate: firstNonEmpty(v.irn_ack_date, d.irn_ack_date),
        qrCode: firstNonEmpty(v.irn_qr_code, d.irn_qr_code),
        cancelled: Boolean(d.irn_cancelled),
        cancelDate: firstNonEmpty(d.irn_cancel_date),
        cancelReason: firstNonEmpty(d.irn_cancel_reason),
        irpSource: firstNonEmpty(d.irn_irp_source),
    };
    const hasEInvoice = Boolean(eInvoice.irn || eInvoice.ackNo || eInvoice.qrCode);

    const billAllocations = Array.isArray(d.bill_allocations)
        ? d.bill_allocations.filter((b) => b && text(b.bill_name))
        : [];

    return {
        partyGstin: firstNonEmpty(d.party_gstin, v.party_gstin, v.party_gst_number, party.gstin),
        partyState: firstNonEmpty(d.party_state, v.party_state, party.state),
        partyAddress: firstNonEmpty(d.party_address, v.party_address, party.address),
        partyMailingName: firstNonEmpty(d.party_mailing_name, party.mailingName),
        partyPincode: firstNonEmpty(d.party_pincode, party.pincode),
        placeOfSupply: firstNonEmpty(d.place_of_supply, v.place_of_supply),
        gstRegType: firstNonEmpty(d.gst_registration_type, party.gstRegType),
        referenceNumber,
        referenceDate,
        consignee,
        hasConsignee,
        dispatch,
        hasDispatch,
        order,
        hasOrder,
        ewayBill,
        hasEwayBill,
        eInvoice,
        hasEInvoice,
        billAllocations,
    };
}

export function buildInvoiceMetaPairs(extended) {
    if (!extended) return [];
    const pairs = [];
    const add = (label, value, dateVal) => {
        const v = text(value);
        if (!v) return;
        const d = formatShortDate(dateVal);
        pairs.push({ label, value: d ? `${v} (${d})` : v });
    };
    add('Delivery Note', extended.dispatch?.deliveryNote, extended.dispatch?.deliveryNoteDate);
    add('Mode / Terms', extended.order?.paymentTerms);
    add('Reference No.', extended.referenceNumber, extended.referenceDate);
    add('Other References', extended.order?.otherReferences);
    add("Buyer's Order No.", extended.order?.buyersOrderNumber, extended.order?.buyersOrderDate);
    add('Dispatch Doc No.', extended.dispatch?.dispatchDocNo);
    add('Dispatched Through', extended.dispatch?.dispatchThrough);
    add('Destination', extended.dispatch?.destination);
    add('LR / RR No.', extended.dispatch?.lrNumber, extended.dispatch?.lrDate);
    add('Vehicle No.', extended.dispatch?.vehicleNumber);
    add('Carrier', extended.dispatch?.carrierName);
    add('Terms of Delivery', extended.order?.termsOfDelivery);
    return pairs;
}

export function extractItemDescription(item) {
    if (!item || typeof item !== 'object') return '';
    return firstNonEmpty(
        item.item_description,
        item.description,
        item.raw_data && typeof item.raw_data === 'object' ? item.raw_data.description : ''
    );
}
