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
        branch: firstNonEmpty(d.bank_branch),
        swiftCode: firstNonEmpty(d.swift_code),
        bsrCode: firstNonEmpty(d.bsr_code),
        favouring: firstNonEmpty(d.bank_favouring),
    };
    const hasBankDetails = Boolean(
        bank.name || bank.accountNumber || bank.ifsc || bank.branch || bank.swiftCode || bank.bsrCode || bank.favouring
    );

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
        udyamNumber: firstNonEmpty(d.udyam_number),
        msmeType: firstNonEmpty(d.msme_type),
        costCentresEnabled: firstNonEmpty(d.cost_centres_enabled),
        tdsDeducteeType: firstNonEmpty(d.tds_deductee_type),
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
    const voucherDateShort = formatShortDate(v.voucher_date || v.invoice_date || v.vch_date);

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
        dispatchFromName: firstNonEmpty(d.dispatch_from_name),
        dispatchFromPlace: firstNonEmpty(d.dispatch_from_place),
        dispatchFromState: firstNonEmpty(d.dispatch_from_state),
        dispatchFromPincode: firstNonEmpty(d.dispatch_from_pincode),
        billToPlace: firstNonEmpty(d.bill_to_place),
        shipToPlace: firstNonEmpty(d.ship_to_place),
    };
    const dispatchFrom = [
        dispatch.dispatchFromName,
        dispatch.dispatchFromPlace,
        dispatch.dispatchFromState,
        dispatch.dispatchFromPincode,
    ].filter(Boolean).join(', ');
    const hasDispatch = Boolean(
        dispatch.deliveryNote || dispatch.dispatchDocNo || dispatch.dispatchThrough
        || dispatch.destination || dispatch.carrierName || dispatch.lrNumber
        || dispatch.vehicleNumber || dispatchFrom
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
        billDate: firstNonEmpty(v.eway_bill_date, d.eway_bill_date),
        docType: firstNonEmpty(d.eway_doc_type),
        subType: firstNonEmpty(d.eway_sub_type),
        distanceKm: firstNonEmpty(d.eway_distance_km),
        transportMode: firstNonEmpty(d.eway_transport_mode, v.transport_mode),
        transporterName: firstNonEmpty(d.eway_transporter_name, v.transporter_name),
        transporterId: firstNonEmpty(v.transporter_gstin, d.eway_transporter_id),
        docDate: firstNonEmpty(d.eway_doc_date, v.eway_doc_date),
        docNo: firstNonEmpty(d.eway_doc_no, v.lr_number),
        vehicleNumber: firstNonEmpty(d.eway_vehicle_number, v.eway_vehicle_number, v.vehicle_number),
        vehicleType: firstNonEmpty(d.eway_vehicle_type),
        consignorPlace: firstNonEmpty(d.eway_consignor_place),
        consignorPincode: firstNonEmpty(d.eway_consignor_pincode),
        consigneePlace: firstNonEmpty(d.eway_consignee_place),
        consigneePincode: firstNonEmpty(d.eway_consignee_pincode),
    };
    const hasEwayBill = Boolean(ewayBill.billNumber || ewayBill.transporterId || ewayBill.distanceKm || Object.keys(d).some(key => key.startsWith('eway_') && d[key]));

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
    const hasEInvoice = Boolean(eInvoice.irn || eInvoice.ackNo || eInvoice.ackDate || eInvoice.qrCode);

    const originalInvoice = {
        number: firstNonEmpty(d.original_invoice_number, v.original_invoice_number),
        date: firstNonEmpty(d.original_invoice_date, v.original_invoice_date),
        reason: firstNonEmpty(d.gst_nature_of_return, v.gst_nature_of_return),
    };
    const hasOriginalInvoice = Boolean(originalInvoice.number || originalInvoice.reason);

    const statutory = {
        isReverseCharge: Boolean(d.is_reverse_charge),
        isEcommerceSupply: Boolean(d.is_ecommerce_supply),
        ecommerceGstin: firstNonEmpty(d.ecommerce_gstin),
        gstSupplyType: firstNonEmpty(d.gst_supply_type),
        shippingBillNo: firstNonEmpty(d.shipping_bill_no),
        shippingBillDate: firstNonEmpty(d.shipping_bill_date),
        portCode: firstNonEmpty(d.port_code),
        lutNumber: firstNonEmpty(d.lut_number),
        lutDate: firstNonEmpty(d.lut_date),
        lutExpiryDate: firstNonEmpty(d.lut_expiry_date),
        bondNumber: firstNonEmpty(d.bond_number),
        billOfEntryNo: firstNonEmpty(d.bill_of_entry_no),
        billOfEntryDate: firstNonEmpty(d.bill_of_entry_date),
    };
    const hasExportImport = Boolean(
        statutory.shippingBillNo || statutory.portCode || statutory.lutNumber
        || statutory.bondNumber || statutory.billOfEntryNo
        || statutory.ecommerceGstin || statutory.gstSupplyType || statutory.isReverseCharge
    );

    const isCancelled = Boolean(v.is_cancelled || d.is_cancelled);
    const isOptional = Boolean(v.is_optional || d.is_optional);
    const isPostDated = Boolean(v.is_post_dated || d.is_post_dated);
    const effectiveDate = firstNonEmpty(v.effective_date, d.effective_date);
    const effectiveDateShort = formatShortDate(effectiveDate);
    const distinctEffectiveDate = (effectiveDate && effectiveDateShort !== voucherDateShort) ? effectiveDate : '';
    const hasStatusBadges = Boolean(isCancelled || isOptional || isPostDated || statutory.isReverseCharge);

    const billAllocations = Array.isArray(d.bill_allocations)
        ? d.bill_allocations.filter((b) => b && (text(b.bill_name) || text(b.bill_type)))
        : [];

    let bankAllocations = Array.isArray(d.bank_allocations)
        ? d.bank_allocations.filter((b) => b && (
            text(b.instrument_number) || text(b.bank_name) || text(b.transaction_type)
            || text(b.ifsc_code) || text(b.account_number) || text(b.payment_favouring)
        ))
        : [];
    if (bankAllocations.length === 0 && (text(v.bank_instrument_number) || text(v.bank_name) || text(v.bank_account_number) || text(v.bank_ifsc))) {
        bankAllocations = [{
            bank_name: firstNonEmpty(v.bank_name),
            instrument_number: firstNonEmpty(v.bank_instrument_number),
            instrument_date: firstNonEmpty(v.bank_instrument_date),
            account_number: firstNonEmpty(v.bank_account_number),
            ifsc_code: firstNonEmpty(v.bank_ifsc),
        }];
    }
    const hasBankAllocations = bankAllocations.length > 0;

    const costCentreAllocations = Array.isArray(d.cost_centre_allocations)
        ? d.cost_centre_allocations.filter((c) => c && text(c.cost_centre))
        : [];
    const hasCostCentres = costCentreAllocations.length > 0;

    return {
        companyGstin: firstNonEmpty(d.company_gstin, v.company_gstin),
        partyGstin: firstNonEmpty(d.party_gstin, v.party_gstin, v.party_gst_number, party.gstin),
        partyState: firstNonEmpty(d.party_state, v.party_state, party.state),
        partyAddress: firstNonEmpty(d.party_address, v.party_address, party.address),
        partyMailingName: firstNonEmpty(d.party_mailing_name, party.mailingName),
        partyPincode: firstNonEmpty(d.party_pincode, party.pincode),
        placeOfSupply: firstNonEmpty(d.place_of_supply, v.place_of_supply),
        gstRegType: firstNonEmpty(d.gst_registration_type, party.gstRegType),
        referenceNumber,
        referenceDate,
        voucherNumberSeries: firstNonEmpty(d.voucher_number_series),
        enteredBy: firstNonEmpty(d.entered_by),
        alteredBy: firstNonEmpty(d.altered_by),
        isCancelled,
        isOptional,
        isPostDated,
        hasStatusBadges,
        effectiveDate,
        distinctEffectiveDate,
        originalInvoice,
        hasOriginalInvoice,
        statutory,
        hasExportImport,
        consignee,
        hasConsignee,
        dispatch: { ...dispatch, dispatchFrom },
        hasDispatch,
        order,
        hasOrder,
        ewayBill,
        hasEwayBill,
        eInvoice,
        hasEInvoice,
        billAllocations,
        bankAllocations,
        hasBankAllocations,
        costCentreAllocations,
        hasCostCentres,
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
    add('Original Invoice No.', extended.originalInvoice?.number, extended.originalInvoice?.date);
    add('Reason for Issue', extended.originalInvoice?.reason);
    if (extended.distinctEffectiveDate) add('Effective Date', formatShortDate(extended.distinctEffectiveDate));
    add("Buyer's Order No.", extended.order?.buyersOrderNumber, extended.order?.buyersOrderDate);
    add('Dispatch Doc No.', extended.dispatch?.dispatchDocNo);
    add('Dispatched Through', extended.dispatch?.dispatchThrough);
    add('Destination', extended.dispatch?.destination);
    add('LR / RR No.', extended.dispatch?.lrNumber, extended.dispatch?.lrDate);
    add('Vehicle No.', extended.dispatch?.vehicleNumber);
    add('Carrier', extended.dispatch?.carrierName);
    add('Terms of Delivery', extended.order?.termsOfDelivery);
    add('Dispatch From', extended.dispatch?.dispatchFrom);
    add('Supply Type', extended.statutory?.gstSupplyType);
    if (extended.statutory?.isReverseCharge) add('Reverse Charge (RCM)', 'Applicable');
    add('E-Commerce GSTIN', extended.statutory?.ecommerceGstin);
    add('Shipping Bill No.', extended.statutory?.shippingBillNo, extended.statutory?.shippingBillDate);
    add('Port Code', extended.statutory?.portCode);
    const lutBond = [extended.statutory?.lutNumber, extended.statutory?.bondNumber].filter(Boolean).join(' / ');
    if (lutBond) {
        const exp = formatShortDate(extended.statutory?.lutExpiryDate);
        add('LUT / Bond No.', exp ? `${lutBond} valid till ${exp}` : lutBond, extended.statutory?.lutDate);
    }
    add('Bill of Entry No.', extended.statutory?.billOfEntryNo, extended.statutory?.billOfEntryDate);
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

export function extractItemMeta(item) {
    if (!item || typeof item !== 'object') {
        return { description: '', batchName: '', godownName: '', mfgDate: '', expiryDate: '', trackingNumber: '', orderNumber: '', costCentre: '', cessRate: null, cessAmount: null };
    }
    const raw = (item.raw_data && typeof item.raw_data === 'object') ? item.raw_data : {};
    return {
        description: extractItemDescription(item),
        batchName: firstNonEmpty(item.batch_name),
        godownName: firstNonEmpty(item.godown_name),
        mfgDate: firstNonEmpty(item.mfg_date, raw.mfg_date),
        expiryDate: firstNonEmpty(item.expiry_date, raw.expiry_date),
        trackingNumber: firstNonEmpty(item.tracking_number, raw.tracking_number),
        orderNumber: firstNonEmpty(item.order_number, raw.order_number),
        costCentre: firstNonEmpty(item.cost_centre, raw.cost_centre),
        cessRate: numOrNull(item.cess_rate ?? raw.cess_rate),
        cessAmount: numOrNull(item.cess_amount ?? raw.cess_amount),
    };
}

export function formatItemSubLine(item, hidden = []) {
    const m = extractItemMeta(item);
    const fields = {description:'description',batch:'batchName',godown:'godownName',mfg:'mfgDate',expiry:'expiryDate',track:'trackingNumber',order:'orderNumber',cost:'costCentre'};
    if (Array.isArray(hidden)) for (const key of hidden) if (fields[key]) m[fields[key]] = '';
    const meta = [
        m.batchName ? `Batch: ${m.batchName}` : '',
        m.godownName ? `Godown: ${m.godownName}` : '',
        m.mfgDate ? `Mfg: ${formatShortDate(m.mfgDate)}` : '',
        m.expiryDate ? `Exp: ${formatShortDate(m.expiryDate)}` : '',
        m.trackingNumber ? `Track: ${m.trackingNumber}` : '',
        m.orderNumber ? `Order: ${m.orderNumber}` : '',
        m.costCentre ? `CC: ${m.costCentre}` : '',
    ].filter(Boolean).join(' • ');
    return [m.description, meta].filter(Boolean).join('\n');
}

export function extractStockItemDetails(item) {
    const s = item || {};
    const raw = (s.raw_data && typeof s.raw_data === 'object') ? s.raw_data : {};
    const alt = (s.alternate_units && typeof s.alternate_units === 'object') ? s.alternate_units : {};
    return {
        alias: firstNonEmpty(s.alias),
        partNo: firstNonEmpty(raw.part_no),
        stockCategory: firstNonEmpty(s.stock_category),
        additionalUnit: firstNonEmpty(s.additional_unit, alt.additional_unit),
        alternateUnitConversion: numOrNull(s.alternate_unit_conversion ?? alt.conversion),
        denominator: numOrNull(raw.denominator ?? alt.denominator),
        taxability: firstNonEmpty(s.taxability),
        gstApplicableText: firstNonEmpty(raw.gst_applicable_text),
        hsnDescription: firstNonEmpty(raw.hsn_description),
        cessRate: numOrNull(raw.cess_rate),
        mrpRate: numOrNull(raw.mrp_rate),
        costingMethod: firstNonEmpty(raw.costing_method),
        valuationMethod: firstNonEmpty(raw.valuation_method),
        isBatchWise: Boolean(raw.is_batch_wise),
        hasMfgDate: Boolean(raw.has_mfg_date),
        isPerishable: Boolean(raw.is_perishable),
        reorderLevel: firstNonEmpty(raw.reorder_level),
        description: firstNonEmpty(raw.description),
        narration: firstNonEmpty(raw.narration),
        inwardQuantity: numOrNull(s.inward_quantity),
        inwardValue: numOrNull(s.inward_value),
        outwardQuantity: numOrNull(s.outward_quantity),
        outwardValue: numOrNull(s.outward_value),
    };
}
