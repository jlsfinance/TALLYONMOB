import { extractItemDescription, extractItemMeta, formatShortDate } from './tallyDetails.mjs';

export const INVOICE_STYLES = [
    {
        id: 'classic',
        name: 'Ledger Classic',
        subtitle: 'Default · Accounting Grid',
        description: 'Traditional accounting grid',
        appName: 'Ledger Classic',
        color: '#193a4a',
        secondary: '#0f172a',
        tint: [248, 250, 252],
        badgeText: 'Default',
    },
    {
        id: 'mybillbook',
        name: 'Indigo',
        subtitle: 'Indigo & Saffron Modern',
        description: 'Modern header, badges & UPI card',
        appName: 'Indigo',
        color: '#3f3d8f',
        secondary: '#f59e0b',
        tint: [238, 240, 251],
        badgeText: 'Signature',
    },
    {
        id: 'vyapar',
        name: 'Crimson',
        subtitle: 'Crimson Dual-Header',
        description: 'Crimson banner, You Saved & tax box',
        appName: 'Crimson',
        color: '#d82e42',
        secondary: '#9f1239',
        tint: [255, 241, 242],
        badgeText: 'Signature',
    },
    {
        id: 'busy',
        name: 'Steel',
        subtitle: 'CA Formal Steel Grid',
        description: 'Boxed CA sheet & tax breakup grid',
        appName: 'Steel',
        color: '#1e3a5f',
        secondary: '#334155',
        tint: [239, 244, 249],
        badgeText: 'Signature',
    },
    {
        id: 'marg',
        name: 'Emerald',
        subtitle: 'Teal Trade & Pharma',
        description: 'Batch and expiry columns',
        appName: 'Emerald',
        color: '#0f5c4d',
        secondary: '#064e3b',
        tint: [236, 253, 245],
        badgeText: 'Signature',
    },
    {
        id: 'ar', name:'AR', appName:'AR', subtitle:'Garment invoice · Design & Size',
        description:'Design, size, net rate and GST on verified garment lines. Standard grid for other items.',
        color:'#172239', secondary:'#111827', tint:[246,246,246], badgeText:'New'
    },
    {
        id: 'prism-grid',
        name: 'Prism Grid',
        appName: 'Prism Grid',
        subtitle: 'Detailed GST & Discount Grid',
        description: 'Monochrome item grid with dispatch details, discounts and tax summary',
        color: '#334155',
        secondary: '#111827',
        tint: [245, 245, 245],
        badgeText: 'New',
    },
];

export function resolveInvoiceStyleId(savedId) {
    const id = String(savedId || '').trim().toLowerCase();
    return INVOICE_STYLES.some((style) => style.id === id) ? id : 'classic';
}

export function getInvoiceTheme(styleId) {
    const resolved = resolveInvoiceStyleId(styleId);
    return INVOICE_STYLES.find((style) => style.id === resolved) || INVOICE_STYLES[0];
}

export function formatMoneyIN(value) {
    return Number(value || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

export function companyMonogram(name) {
    const words = String(name || 'CO')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return 'CO';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function classifyVoucherDocument(invoice, items = []) {
    const vType = String(invoice?.voucher_type || '').toLowerCase();
    const isPurchase = vType.includes('purchase');
    const isJournal = /\bjournal\b/.test(vType);
    const isContra = !isJournal && /\bcontra\b/.test(vType);
    const isReceipt = !isJournal && !isContra && /\breceipt\b(?!\s+note)/.test(vType);
    const isPayment = !isJournal && !isContra && !isReceipt && /\bpayment\b/.test(vType);
    const isCreditNote = vType.includes('credit note');
    const isDebitNote = vType.includes('debit note');
    const hasItems = Array.isArray(items) && items.length > 0;
    const isAccountingVoucher = isReceipt || isPayment || isContra || (isJournal && !hasItems);

    let heading = vType === 'retail invoice' ? 'RETAIL INVOICE' : 'TAX INVOICE';
    if (isReceipt) heading = 'RECEIPT VOUCHER';
    else if (isPayment) heading = 'PAYMENT VOUCHER';
    else if (isContra) heading = 'CONTRA VOUCHER';
    else if (isJournal) heading = 'JOURNAL VOUCHER';
    else if (isCreditNote) heading = 'CREDIT NOTE';
    else if (isDebitNote) heading = 'DEBIT NOTE';
    else if (isPurchase) heading = 'PURCHASE VOUCHER';

    let partyRoleLabel = isPurchase ? 'PURCHASER' : 'BILL TO';
    if (isReceipt) partyRoleLabel = 'RECEIVED FROM';
    else if (isPayment) partyRoleLabel = 'PAID TO';
    else if (isContra) partyRoleLabel = 'ACCOUNT / TRANSFER';
    else if (isJournal && isAccountingVoucher) partyRoleLabel = 'PARTY / ACCOUNT';

    return {
        isPurchase,
        isReceipt,
        isPayment,
        isContra,
        isJournal,
        isCreditNote,
        isDebitNote,
        isAccountingVoucher,
        heading,
        partyRoleLabel,
    };
}

export function buildPartiesModel(invoice, company, ext, docKind) {
    const firm = {
        name: company?.name || '',
        address: company?.address || '',
        gstin: company?.gstin || ext?.companyGstin || '',
        state: company?.state || '',
        phone: company?.phone || company?.phone_number || '',
        email: company?.email || '',
    };
    const party = {
        name: ext?.partyMailingName || invoice?.party_ledger_name || 'Cash',
        address: [
            ext?.partyAddress,
            [ext?.partyState, ext?.partyPincode].filter(Boolean).join(' - '),
        ]
            .filter(Boolean)
            .join('\n'),
        gstin: ext?.partyGstin || '',
        state: ext?.partyState || ext?.placeOfSupply || '',
        phone: invoice?.party_phone || '',
        email: invoice?.party_email || '',
    };
    if (docKind.isPurchase && !docKind.isAccountingVoucher) {
        return { purchase: true, seller: party, buyer: firm };
    }
    return { purchase: false, seller: firm, buyer: party };
}

function formatTradeSubText(item, splitBatchColumns) {
    if (!splitBatchColumns) {
        const m = extractItemMeta(item);
        const meta = [
            m.batchName ? `Batch: ${m.batchName}` : '',
            m.godownName ? `Godown: ${m.godownName}` : '',
            m.mfgDate ? `Mfg: ${formatShortDate(m.mfgDate)}` : '',
            m.expiryDate ? `Exp: ${formatShortDate(m.expiryDate)}` : '',
            m.trackingNumber ? `Track: ${m.trackingNumber}` : '',
            m.orderNumber ? `Order: ${m.orderNumber}` : '',
            m.costCentre ? `CC: ${m.costCentre}` : '',
        ]
            .filter(Boolean)
            .join(' • ');
        return [m.description, meta].filter(Boolean).join('\n');
    }

    const m = extractItemMeta(item);
    const extraMeta = [
        m.godownName ? `Godown: ${m.godownName}` : '',
        m.trackingNumber ? `Track: ${m.trackingNumber}` : '',
        m.orderNumber ? `Order: ${m.orderNumber}` : '',
        m.costCentre ? `CC: ${m.costCentre}` : '',
    ]
        .filter(Boolean)
        .join(' • ');
    return [extractItemDescription(item), extraMeta].filter(Boolean).join('\n');
}

export function buildThemeDocumentData({
    invoice,
    company,
    items = [],
    ledgerEntries = [],
    visibility = {},
    ext,
    themeId,
}) {
    const docKind = classifyVoucherDocument(invoice, items);
    const parties = buildPartiesModel(invoice, company, ext, docKind);
    const resolvedTheme = resolveInvoiceStyleId(themeId);
    const isMarg = resolvedTheme === 'marg';
    const isVyapar = resolvedTheme === 'vyapar';

    const showCess = Boolean(
        visibility.hasCess || items.some((item) => (extractItemMeta(item).cessRate || 0) > 0)
    );
    const hasBatchData = isMarg && items.some((item) => extractItemMeta(item).batchName);
    const hasMfgExpData =
        isMarg &&
        items.some((item) => {
            const m = extractItemMeta(item);
            return Boolean(m.mfgDate || m.expiryDate);
        });

    const columns = [{ key: 'sno', title: '#', align: 'center' }];
    columns.push({
        key: 'name',
        title: isVyapar ? 'Item Name' : resolvedTheme === 'busy' ? 'Description of Goods' : 'Items / Description',
        align: 'left',
    });
    if (visibility.hasHSN) columns.push({ key: 'hsn', title: isVyapar || resolvedTheme === 'busy' ? 'HSN/SAC' : 'HSN', align: 'center' });
    if (hasBatchData) columns.push({ key: 'batch', title: 'Batch', align: 'center' });
    if (hasMfgExpData) columns.push({ key: 'mfgExp', title: 'Mfg / Exp', align: 'center' });
    if (visibility.hasQty) columns.push({ key: 'qty', title: 'Qty', align: 'right' });
    if (visibility.hasUnit) columns.push({ key: 'unit', title: 'Unit', align: 'center' });
    if (visibility.mrpValues) columns.push({ key: 'mrp', title: 'MRP', align: 'right' });
    if (visibility.hasRate) columns.push({ key: 'rate', title: isVyapar ? 'Price/Unit' : 'Rate', align: 'right' });
    if (visibility.hasDiscount) columns.push({ key: 'discount', title: 'Disc %', align: 'right' });
    if (visibility.hasGST) columns.push({ key: 'gst', title: 'GST %', align: 'right' });
    if (showCess) columns.push({ key: 'cess', title: 'Cess %', align: 'right' });
    columns.push({ key: 'amount', title: 'Amount', align: 'right' });

    let totalQty = 0;
    let totalSaved = 0;
    const rows = items.map((item, idx) => {
        const meta = extractItemMeta(item);
        const hsn = item.hsn_code && item.hsn_code !== '-' ? String(item.hsn_code) : '';
        const itemGst = visibility.hasGST ? Number(item.gst_rate) || 0 : 0;
        const discPct = Number(item.discount_percent || item.discount || 0);
        const qtyNum = Number(item.quantity || 0);
        const rateNum = Number(item.rate || 0);
        const amtNum = Number(item.amount || 0);
        totalQty += qtyNum;

        const gross = Number(item.gross_amount || 0) || (qtyNum > 0 && rateNum > 0 ? qtyNum * rateNum : amtNum);
        const savedOnLine = Number(item.discount_amount || 0) || (gross > amtNum && discPct > 0 ? gross - amtNum : 0);
        if (savedOnLine > 0) totalSaved += savedOnLine;

        const mfgExpParts = [
            meta.mfgDate ? `M:${formatShortDate(meta.mfgDate)}` : '',
            meta.expiryDate ? `E:${formatShortDate(meta.expiryDate)}` : '',
        ].filter(Boolean);

        return {
            sno: idx + 1,
            name: item.stock_item_name || item.item_name || item.name || 'Item',
            sub: formatTradeSubText(item, hasBatchData || hasMfgExpData),
            hsn,
            batch: meta.batchName || '',
            mfgExp: mfgExpParts.join(' / '),
            qty: qtyNum,
            unit: item.unit || '',
            mrp: visibility.mrpValues?.[idx] ? formatMoneyIN(visibility.mrpValues[idx]) : '',
            rate: formatMoneyIN(rateNum),
            discount: discPct > 0 ? `${discPct}%` : '',
            gst: itemGst > 0 ? `${itemGst}%` : '',
            cess: meta.cessRate ? `${meta.cessRate}%` : '',
            amount: formatMoneyIN(amtNum),
        };
    });

    for (const adj of invoice?.adjustments || []) {
        if (String(adj?.label || '').toLowerCase().includes('discount') && Number(adj.amount) < 0) {
            totalSaved += Math.abs(Number(adj.amount));
        }
    }

    const totals = [
        invoice?.adjustments?.length && invoice.item_subtotal != null ? ['Item Subtotal', invoice.item_subtotal] : ['Taxable Value', invoice?.taxable_amount],
        ['CGST', invoice?.cgst_amount],
        ['SGST', invoice?.sgst_amount],
        ['IGST', invoice?.igst_amount],
        ['Cess', invoice?.cess_amount],
        ...((invoice?.adjustments || []).map(({ label, amount }) => [label, amount])),
        ['Round Off', invoice?.round_off],
    ].filter(([label, value]) => label === 'Taxable Value' || Math.abs(Number(value || 0)) > 0.001);

    const isDr = (entry) => entry?.is_debit === true || entry?.is_debit === 'true';
    const validLedgers = (ledgerEntries || []).filter(
        (entry) => entry?.ledger_name && Math.abs(Number(entry.amount) || 0) > 0
    );
    const ledgerRows = validLedgers.map((entry, idx) => {
        const debit = isDr(entry);
        const absAmt = Math.abs(Number(entry.amount) || 0);
        return {
            sno: idx + 1,
            ledgerName: entry.ledger_name,
            type: debit ? 'Dr' : 'Cr',
            debitAmount: debit ? formatMoneyIN(absAmt) : '',
            creditAmount: !debit ? formatMoneyIN(absAmt) : '',
            rawDebit: debit ? absAmt : 0,
            rawCredit: !debit ? absAmt : 0,
        };
    });
    const drTotal = ledgerRows.reduce((s, r) => s + r.rawDebit, 0);
    const crTotal = ledgerRows.reduce((s, r) => s + r.rawCredit, 0);

    const partyDisplay =
        invoice?.party_ledger_name
        || validLedgers.find((entry) => isDr(entry) === docKind.isPayment)?.ledger_name
        || validLedgers.find(isDr)?.ledger_name
        || 'Party';
    const amountFormatted = `Rs. ${formatMoneyIN(Math.abs(invoice?.net_amount || 0))}`;
    const modeSuffix = invoice?.payment_mode ? ` via ${invoice.payment_mode}` : '';
    let voucherStatement = '';
    if (docKind.isReceipt) {
        voucherStatement = `Received with thanks from ${partyDisplay} a sum of ${amountFormatted}${modeSuffix}.`;
    } else if (docKind.isPayment) {
        voucherStatement = `Paid to ${partyDisplay} a sum of ${amountFormatted}${modeSuffix}.`;
    } else if (docKind.isContra) {
        voucherStatement = `Bank / Cash transfer voucher recorded for ${amountFormatted}.`;
    } else if (docKind.isJournal) {
        voucherStatement = `Journal adjustment entry for ${partyDisplay} (${amountFormatted}).`;
    }

    return {
        themeId: resolvedTheme,
        docKind,
        parties,
        columns,
        rows,
        totalQty,
        totalSaved: Math.round((totalSaved + Number.EPSILON) * 100) / 100,
        totals,
        ledgerRows,
        drTotal,
        crTotal,
        voucherStatement,
    };
}
