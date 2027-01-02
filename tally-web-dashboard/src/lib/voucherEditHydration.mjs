import {lineMrp} from './itemMrp.mjs';
import {invoiceItems} from './saleChecks.mjs';
import {postedLedger,savedLedgers} from './additionalLedgers.mjs';
import { invoiceAdjustments,extractVoucherAdjustments } from './invoiceAdjustments.mjs';
import { resolveHsn } from './invoiceMasterFields.mjs';
import { extractEditableExtendedFields } from './voucherExtendedFields.mjs';
import { computeItemDiscount, roundMoney, salePrice } from './voucherEditTotals.mjs';

// A Tally percentage can be rounded even when the original discount was in rupees.
export function savedLineDiscount(item, qty, rate, amount, pct) {
    const raw = item.raw_data || {};
    const mrp = Number(raw.mrp_rate ?? item.mrp_rate);
    const value = Number(raw.mrp_discount_value ?? item.mrp_discount_value);
    const type = raw.mrp_discount_type ?? item.mrp_discount_type ?? 'PERCENTAGE';
    const gross = roundMoney(qty * rate);
    if (mrp > 0 && value > 0 && !pct && gross === amount) {
        const price = salePrice({mrp_rate:mrp, rate:mrp, discount_value:value, discount_type:type});
        if (!price.invalidMrpDiscount && price.rate === rate)
            return {mrp_discount_value:value, mrp_discount_type:type, discount_type:'PERCENTAGE', discount_value:0};
    }
    if (gross > amount && amount >= 0 && pct >= 0 && pct <= 100) {
        const fixed = roundMoney(gross - amount);
        if ((raw.discount_type === 'AMOUNT' && Number(raw.discount_value) === fixed)
            || computeItemDiscount(qty,rate,'PERCENTAGE',pct).taxable_amount !== amount)
            return {discount_type:'AMOUNT', discount_value:fixed};
    }
    return {discount_type:'PERCENTAGE', discount_value:pct};
}

const STANDARD_GST_RATES = [0.25, 1, 1.5, 3, 5, 12, 18, 28];

const isTaxLedgerName = (name) => {
    const upper = String(name || '').toUpperCase();
    return upper.includes('CGST') || upper.includes('SGST') || upper.includes('UTGST')
        || upper.includes('IGST') || upper.includes('CENTRAL GST') || upper.includes('STATE GST')
        || upper.includes('INTEGRATED GST') || upper.includes('CENTRAL TAX')
        || upper.includes('STATE TAX') || upper.includes('INTEGRATED TAX') || /\bCESS\b/.test(upper);
};

const isAdjustmentLedgerName = (name) => {
    const lower = String(name || '').trim().toLowerCase();
    return /\bround(?:[\s-]*off|ing)?\b/.test(lower)
        || /\b(?:discounts?|disc)\b/.test(lower)
        || /\b(?:freight|shipping|carriage)\b/.test(lower)
        || /\b(?:packing|packaging)\b/.test(lower);
};

export function normalizeAccountingEntry(entry) {
    const debitRaw = entry?.is_debit;
    let isDebit;
    if (debitRaw === true || debitRaw === 'true' || debitRaw === 1) {
        isDebit = true;
    } else if (debitRaw === false || debitRaw === 'false' || debitRaw === 0) {
        isDebit = false;
    } else if (entry?.type !== undefined && entry?.type !== null && String(entry.type).trim() !== '') {
        isDebit = String(entry.type).trim().toLowerCase() === 'dr';
    } else {
        isDebit = Number(entry?.amount) < 0;
    }

    return {
        ledger_name: String(entry?.ledger_name || '').trim(),
        is_debit: isDebit,
        amount: Math.abs(Number(entry?.amount) || 0),
    };
}

export function resolveSavedItemGstRate(item, stock, { voucherDate, allTax, net, itemCount, effectiveGstRate }) {
    const explicitGst = item?.gst_rate ?? item?.gstRate;
    if (explicitGst !== undefined && explicitGst !== null && explicitGst !== '' && Number.isFinite(Number(explicitGst))) {
        return Number(explicitGst);
    }

    const savedTaxRate = item?.tax_rate;
    if (savedTaxRate !== undefined && savedTaxRate !== null && savedTaxRate !== '' && Number(savedTaxRate) > 0 && Number.isFinite(Number(savedTaxRate))) {
        return Number(savedTaxRate);
    }

    if (allTax === 0) return 0;

    if (itemCount === 1 && net > 0) {
        return roundMoney((allTax * 100) / net);
    }

    if (stock && (stock.gst_rate != null || stock.gst_details?.effective_rates?.length)) {
        return effectiveGstRate(stock, voucherDate);
    }

    return '';
}

function hydrateLineItem(item, defaultGstRate = 0) {
    const quantity = Number(item?.quantity ?? item?.qty) || 0;
    const rate = Number(item?.rate) || 0;
    const discountType = String(item?.discount_type || item?.discountType || '').toUpperCase() === 'AMOUNT'
        ? 'AMOUNT'
        : 'PERCENTAGE';

    const rawDiscountVal = discountType === 'AMOUNT'
        ? Number(item?.discount_amount ?? item?.discountAmount ?? item?.discount_value ?? item?.discountValue ?? 0) || 0
        : Number(item?.discount_percent ?? item?.discountPercent ?? item?.discount ?? item?.discount_value ?? item?.discountValue ?? 0) || 0;

    const gross = roundMoney(quantity * rate);
    const discountPercent = discountType === 'AMOUNT'
        ? (gross > 0 ? roundMoney((rawDiscountVal / gross) * 100) : 0)
        : rawDiscountVal;

    const explicitTaxable = item?.taxable_amount ?? item?.base_amount;
    let amount;
    if (explicitTaxable !== undefined && explicitTaxable !== null && explicitTaxable !== '' && Number.isFinite(Number(explicitTaxable))) {
        amount = Math.abs(Number(explicitTaxable));
    } else if (item?.amount !== undefined && item?.amount !== null && item?.amount !== '' && Number.isFinite(Number(item.amount))) {
        amount = Math.abs(Number(item.amount));
    } else {
        amount = computeItemDiscount(quantity, rate, discountType, rawDiscountVal).taxable_amount;
    }

    const rawGst = item?.gst_rate ?? item?.gstRate ?? item?.tax_rate;
    const gstRate = (rawGst !== undefined && rawGst !== null && rawGst !== '' && Number.isFinite(Number(rawGst)))
        ? Number(rawGst)
        : defaultGstRate;

    return {
        ...lineMrp(item),
        ...(item.mrp_discount_value > 0 ? {mrp_discount_value:item.mrp_discount_value,
            mrp_discount_type:item.mrp_discount_type} : {}),
        stock_item_name: item?.stock_item || item?.stock_item_name || item?.item_name || item?.name || item?.description || '',
        hsn_code: resolveHsn(item?.hsn_code, item?.hsn) || String(item?.hsn_code ?? item?.hsn ?? '').trim(),
        unit: item?.unit || '',
        quantity,
        actual_quantity: item?.actual_quantity != null && Number.isFinite(Number(item.actual_quantity)) ? Number(item.actual_quantity) : null,
        billed_quantity: item?.billed_quantity != null && Number.isFinite(Number(item.billed_quantity)) ? Number(item.billed_quantity) : null,
        rate,
        discount_type: discountType,
        discount_value: rawDiscountVal,
        discount: discountPercent,
        amount,
        gst_rate: gstRate,
        cess_rate: item?.cess_rate ?? null,
        cess_amount: Number(item?.cess_amount ?? 0),
        item_description: String(item?.item_description || item?.raw_data?.description || '').trim(),
        godown_name: String(item?.godown_name || '').trim(),
        batch_name: String(item?.batch_name || '').trim(),
        mfg_date: String(item?.mfg_date || item?.raw_data?.mfg_date || '').trim().slice(0, 10),
        expiry_date: String(item?.expiry_date || item?.raw_data?.expiry_date || '').trim(),
        tracking_number: String(item?.tracking_number || item?.raw_data?.tracking_number || '').trim(),
        order_number: String(item?.order_number || item?.raw_data?.order_number || '').trim(),
        cost_centre: String(item?.cost_centre || item?.raw_data?.cost_centre || '').trim(),
    };
}

// queue_series_invoice reserves a custom Tally name but routes creates through Sales.
export function seriesSaleName(row) {
    const data = row?.voucher_data;
    if (data?.syncora_series !== '1' || data.is_modification || data.original_voucher_id ||
        row.transaction_type === 'VOUCHER_EDIT') return '';
    return data.voucher_type_name || data.voucher_type || 'Sales';
}

export function hydratePendingVoucher(pData) {
    const vd = pData?.voucher_data || {};
    const voucherType = seriesSaleName(pData) ? 'Sales' : vd.voucher_type_name || vd.voucher_type || pData?.transaction_type || 'Sales';
    const rawItems = invoiceItems(vd);

    const items = rawItems.map(item => hydrateLineItem(item, 0));
    const accountingEntries = (vd.ledger_entries || vd.entries || []).map(normalizeAccountingEntry);
    const partyName = vd.party_name || vd.customerName || '';

    let cashBankLedger = String(vd.cash_bank_ledger || '').trim();
    if (!cashBankLedger && ['Receipt', 'Payment'].includes(voucherType) && accountingEntries.length) {
        cashBankLedger = accountingEntries.find(e => e.ledger_name && e.ledger_name.toLowerCase() !== partyName.trim().toLowerCase())?.ledger_name || '';
    }

    const igst = Number(vd.igst_amount ?? vd.totalIgst ?? 0) || 0;
    const partyState = vd.party_state || vd.customerState || vd.state || '';
    const placeOfSupply = vd.place_of_supply || partyState || '';

    const extended = extractEditableExtendedFields(vd, vd);
    return {
        partyName,
        voucherDate: String(vd.voucher_date || vd.date || '').slice(0, 10),
        voucherType,
        narration: vd.narration || '',
        referenceNumber: String(vd.reference_number || '').trim(),
        referenceDate: String(vd.reference_date || '').slice(0, 10),
        amount: Number(vd.total_amount || vd.grand_total || vd.amount) || 0,
        cashBankLedger,
        accountingEntries,
        taxMode: vd.tax_mode || (igst > 0 ? 'inter' : 'intra'),
        additionalLedgers:savedLedgers(vd),
        billPercent:vd.discount_type==='PERCENTAGE' ? Number(vd.discount_value || 0) : null,
        freight: Number(vd.freight_amount ?? vd.freight ?? 0) || 0,
        packing: Number(vd.packing_amount ?? vd.packing ?? 0) || 0,
        billDiscount: Math.abs(Number(vd.discount_amount ?? vd.discountAmount ?? 0) || 0),
        roundOff: Number(vd.round_off ?? vd.roundUpAmount ?? 0) || 0,
        autoRound: vd.auto_round === true,
        placeOfSupply,
        partyState,
        partyGstin: vd.party_gstin || vd.customerGstin || '',
        partyAddress: vd.party_address || vd.customerAddress || '',
        freightLedger: vd.freight_ledger || '',
        packingLedger: vd.packing_ledger || '',
        discountLedger: vd.discount_ledger || '',
        roundOffLedger: vd.round_off_ledger || '',
        salesLedger: vd.sales_ledger || '',
        purchaseLedger: vd.purchase_ledger || '',
        cgstLedger: vd.cgst_ledger || '',
        sgstLedger: vd.sgst_ledger || '',
        igstLedger: vd.igst_ledger || '',
        cessLedger: vd.cess_ledger || '',
        unallocatedCess: Math.max(0, Number(vd.unallocated_cess ?? (Number(vd.cess_amount ?? 0)
            - items.reduce((sum, item) => sum + item.cess_amount, 0)))),
        extended,
        items,
    };
}

export function hydrateSyncedVoucher(vData, ledgerEntries, stockEntries, masters, effectiveGstRate) {
    const entries = Array.isArray(ledgerEntries) ? ledgerEntries : [];
    const normalizedEntries = entries.map(normalizeAccountingEntry);
    const partyLower = String(vData?.party_name || '').trim().toLowerCase();

    const otherLedger = normalizedEntries
        .map(e => e.ledger_name)
        .find(name => name && name.toLowerCase() !== partyLower && !isTaxLedgerName(name) && !isAdjustmentLedgerName(name))
        || normalizedEntries.map(e => e.ledger_name).find(name => name && name.toLowerCase() !== partyLower)
        || '';

    let inventoryItems = Array.isArray(stockEntries) && stockEntries.length > 0 ? stockEntries : [];
    if (inventoryItems.length === 0 && vData?.raw_data?.inventory_entries?.length) {
        inventoryItems = vData.raw_data.inventory_entries;
    }
    if (inventoryItems.length === 0 && vData?.inventory_entries?.length) {
        inventoryItems = vData.inventory_entries;
    }

    const findTax = (matcher) => {
        const matched = normalizedEntries.filter(e => matcher(String(e.ledger_name).toUpperCase()));
        return {
            amount: roundMoney(matched.reduce((sum, e) => sum + Math.abs(Number(e.amount) || 0), 0)),
            ledger: matched[0]?.ledger_name || '',
        };
    };

    const cgstInfo = findTax(u => u.includes('CGST') || u.includes('CENTRAL GST') || u.includes('CENTRAL TAX'));
    const sgstInfo = findTax(u => u.includes('SGST') || u.includes('UTGST') || u.includes('STATE GST') || u.includes('STATE TAX'));
    const igstInfo = findTax(u => u.includes('IGST') || u.includes('INTEGRATED GST') || u.includes('INTEGRATED TAX'));

    const cgst = cgstInfo.amount || Number(vData?.cgst_amount) || 0;
    const sgst = sgstInfo.amount || Number(vData?.sgst_amount) || 0;
    const igst = igstInfo.amount || Number(vData?.igst_amount) || 0;
    const allTax = roundMoney(cgst + sgst + igst);
    const net = roundMoney(inventoryItems.reduce((sum, i) => {
        const lineAmt = i?.amount !== undefined && i?.amount !== null
            ? Math.abs(Number(i.amount) || 0)
            : Math.abs((Number(i?.quantity) || 0) * (Number(i?.rate) || 0));
        return sum + lineAmt;
    }, 0));

    let usedFallbackMasterOnly = true;
    const items = inventoryItems.map(item => {
        const itemName = String(item?.stock_item_name || item?.item_name || item?.name || '').trim().toLowerCase();
        const stock = (masters || []).find(s => String(s?.name || '').trim().toLowerCase() === itemName);
        const hasSavedRate = (item?.gst_rate !== undefined && item?.gst_rate !== null && item?.gst_rate !== '')
            || (item?.tax_rate !== undefined && item?.tax_rate !== null && item?.tax_rate !== '' && Number(item.tax_rate) > 0);
        if (hasSavedRate) usedFallbackMasterOnly = false;

        const gstRate = resolveSavedItemGstRate(item, stock, {
            voucherDate: vData?.voucher_date,
            allTax,
            net,
            itemCount: inventoryItems.length,
            effectiveGstRate,
        });

        const qty = Number(item?.quantity) || 0;
        const rate = Number(item?.rate) || 0;
        const absAmt = item?.amount !== undefined && item?.amount !== null
            ? Math.abs(Number(item.amount) || 0)
            : roundMoney(qty * rate);
        const discountPct = Number(
            item?.discount_percent
            ?? item?.discount
            ?? (qty * rate > 0 ? Math.max(0, roundMoney(100 * (1 - absAmt / (qty * rate)))) : 0)
        ) || 0;

        return {
            ...lineMrp(item,stock),
            ...savedLineDiscount(item, qty, rate, absAmt, discountPct),
            stock_item_name: item?.stock_item_name || item?.item_name || item?.name || '',
            hsn_code: item?.hsn_code || stock?.hsn_code || '',
            unit: item?.unit || stock?.unit || '',
            quantity: qty,
            actual_quantity: item?.actual_quantity != null && Number.isFinite(Number(item.actual_quantity)) ? Number(item.actual_quantity) : null,
            billed_quantity: item?.billed_quantity != null && Number.isFinite(Number(item.billed_quantity)) ? Number(item.billed_quantity) : null,
            rate,
            discount: discountPct,
            amount: absAmt,
            gst_rate: gstRate,
            cess_rate: item?.cess_rate ?? null,
            cess_amount: Number(item?.cess_amount ?? 0),
            item_description: String(item?.item_description || item?.raw_data?.description || '').trim(),
            godown_name: String(item?.godown_name || '').trim(),
            batch_name: String(item?.batch_name || '').trim(),
            mfg_date: String(item?.mfg_date || item?.raw_data?.mfg_date || '').trim().slice(0, 10),
            expiry_date: String(item?.expiry_date || item?.raw_data?.expiry_date || '').trim(),
            tracking_number: String(item?.tracking_number || item?.raw_data?.tracking_number || '').trim(),
            order_number: String(item?.order_number || item?.raw_data?.order_number || '').trim(),
            cost_centre: String(item?.cost_centre || item?.raw_data?.cost_centre || '').trim(),
        };
    });

    // Legacy multi-item rows synced before line tax_rate was populated may have 0 saved per line
    // while the invoice actually billed a uniform standard GST rate different from the stock master.
    if (usedFallbackMasterOnly && items.length > 1 && allTax > 0 && net > 0) {
        const masterTaxSum = roundMoney(items.reduce((sum, i) => sum + (Number(i.amount) || 0) * (Number(i.gst_rate) || 0) / 100, 0));
        if (Math.abs(masterTaxSum - allTax) > 1) {
            const best = STANDARD_GST_RATES
                .map(r => ({ rate: r, err: Math.abs(roundMoney((net * r) / 100) - allTax) }))
                .sort((a, b) => a.err - b.err)[0];
            if (best && best.err <= 0.5) {
                items.forEach(item => { item.gst_rate = best.rate; });
            }
        }
    }

    const adj = extractVoucherAdjustments(normalizedEntries, vData?.voucher_family || vData?.voucher_type, vData?.party_name);
    const freight = adj.freight !== 0 ? adj.freight : (Number(vData?.freight_amount) || 0);
    const packing = adj.packing !== 0 ? adj.packing : (Number(vData?.packing_amount) || 0);
    const billDiscount = adj.discount !== 0
        ? Math.abs(adj.discount)
        : Math.abs(Number(vData?.discount_amount) || 0);
    const roundOff = adj.roundOff !== null ? adj.roundOff : (Number(vData?.round_off) || 0);

    const tallyDetails = vData?.tally_invoice_details || {};
    const partyState = tallyDetails.party_state || vData?.party_state || '';
    const placeOfSupply = tallyDetails.place_of_supply || vData?.place_of_supply || partyState || '';
    const partyGstin = tallyDetails.party_gstin || vData?.party_gstin || '';
    const partyAddress = tallyDetails.party_address || vData?.party_address || '';

    const itemLedgers = Array.isArray(tallyDetails.item_ledgers) ? tallyDetails.item_ledgers : [];
    const fallbackAccountLedger = itemLedgers[0]
        || normalizedEntries.find(e=> net>0 && Math.abs(e.amount)===net && e.ledger_name?.toLowerCase()!==partyLower && !isTaxLedgerName(e.ledger_name))?.ledger_name
        || normalizedEntries.find(e =>
            e.ledger_name
            && e.ledger_name.toLowerCase() !== partyLower
            && !isTaxLedgerName(e.ledger_name)
            && !isAdjustmentLedgerName(e.ledger_name)
        )?.ledger_name
        || '';

    const isPurchaseLike = ['Purchase', 'Debit Note'].includes(vData?.voucher_family || vData?.voucher_type);
    const cessInfo = findTax(u => /\bCESS\b/.test(u));
    const recordedCess = cessInfo.amount || Number(vData?.cess_amount) || 0;
    const lineCess = items.reduce((sum, row) => sum + (row.cess_rate == null
        ? row.cess_amount : roundMoney(row.amount * Number(row.cess_rate) / 100)), 0);

    const extended = extractEditableExtendedFields(vData, tallyDetails);
    const posted = invoiceAdjustments(normalizedEntries,vData.voucher_family || vData.voucher_type,
        vData.party_name,net, Number(vData.grand_total ?? vData.total_amount) - net - allTax - recordedCess);
    const additionalLedgers=posted.rows.filter(r=>!/\b(?:discounts?|disc)\b/i.test(r.label) &&
        !isTaxLedgerName(r.label) && !itemLedgers.includes(r.label) &&
        r.label!==tallyDetails.sales_ledger && r.label!==tallyDetails.purchase_ledger &&
        r.label!==vData.sales_ledger && r.label!==vData.purchase_ledger)
        .map(r=>postedLedger(r.label,r.amount));
    if (!additionalLedgers.length) additionalLedgers.push(...savedLedgers(vData));

    return {
        taxMode: igst > 0 ? 'inter' : 'intra',
        additionalLedgers,
        freight,
        packing,
        billDiscount,
        roundOff,
        autoRound: roundOff !== 0 && Math.abs(roundOff) <= 0.5 && Number.isInteger(Number(vData?.total_amount)),
        cashBankLedger: otherLedger,
        accountingEntries: normalizedEntries,
        referenceNumber: String(tallyDetails.reference_number ?? vData?.reference_number ?? '').trim(),
        referenceDate: String(tallyDetails.reference_date ?? vData?.reference_date ?? '').slice(0, 10),
        placeOfSupply,
        partyState,
        partyGstin,
        partyAddress,
        freightLedger: adj.freightLedger || '',
        packingLedger: adj.packingLedger || '',
        discountLedger: adj.discountLedger || '',
        roundOffLedger: adj.roundOffLedger || '',
        salesLedger: !isPurchaseLike ? (vData.sales_ledger || tallyDetails.sales_ledger || fallbackAccountLedger) : '',
        purchaseLedger: isPurchaseLike ? (vData.purchase_ledger || tallyDetails.purchase_ledger || fallbackAccountLedger) : '',
        cgstLedger: cgstInfo.ledger || '',
        sgstLedger: sgstInfo.ledger || '',
        igstLedger: igstInfo.ledger || '',
        cessLedger: cessInfo.ledger || '',
        cessAmount: recordedCess || lineCess,
        unallocatedCess: Math.max(0, roundMoney(recordedCess - lineCess)),
        extended,
        taxableAmount: net,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        items,
    };
}
