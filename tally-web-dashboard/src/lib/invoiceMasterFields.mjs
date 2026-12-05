export const masterNameKey = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
export function resolveHsn(...values) {
    for (const value of values) {
        const code = String(value ?? '').trim();
        if (/^\d{2}(?:\d{2}){0,3}$/.test(code)) return code;
    }
    return '';
}
export const summaryHsn = code => resolveHsn(code) || 'Not available';

const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]+/g;
const INVALID_UNITS = new Set(['not applicable', 'n/a', 'na', 'none', '-', 'null', 'undefined']);
const INVALID_STOCK_NAMES = new Set(['unknown', 'stock item', 'null', 'undefined']);

export function cleanTallyText(value) {
    return String(value ?? '')
        .replace(CONTROL_CHARS_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function resolveUnit(...values) {
    for (const value of values) {
        const cleaned = cleanTallyText(value);
        if (cleaned && !INVALID_UNITS.has(cleaned.toLowerCase())) {
            return cleaned;
        }
    }
    return '';
}

export function resolveStockGroup(value, fallback = 'Primary') {
    const cleaned = cleanTallyText(value);
    if (!cleaned || cleaned.toLowerCase() === 'not applicable') {
        return fallback;
    }
    return cleaned;
}

export function isValidStockItemName(value) {
    const cleaned = cleanTallyText(value);
    return Boolean(cleaned) && !INVALID_STOCK_NAMES.has(cleaned.toLowerCase());
}

export const GST_STATE_CODES = Object.freeze({
    '01': 'Jammu & Kashmir',
    '02': 'Himachal Pradesh',
    '03': 'Punjab',
    '04': 'Chandigarh',
    '05': 'Uttarakhand',
    '06': 'Haryana',
    '07': 'Delhi',
    '08': 'Rajasthan',
    '09': 'Uttar Pradesh',
    '10': 'Bihar',
    '11': 'Sikkim',
    '12': 'Arunachal Pradesh',
    '13': 'Nagaland',
    '14': 'Manipur',
    '15': 'Mizoram',
    '16': 'Tripura',
    '17': 'Meghalaya',
    '18': 'Assam',
    '19': 'West Bengal',
    '20': 'Jharkhand',
    '21': 'Odisha',
    '22': 'Chhattisgarh',
    '23': 'Madhya Pradesh',
    '24': 'Gujarat',
    '25': 'Daman & Diu',
    '26': 'Dadra & Nagar Haveli and Daman & Diu',
    '27': 'Maharashtra',
    '28': 'Andhra Pradesh',
    '29': 'Karnataka',
    '30': 'Goa',
    '31': 'Lakshadweep',
    '32': 'Kerala',
    '33': 'Tamil Nadu',
    '34': 'Puducherry',
    '35': 'Andaman & Nicobar Islands',
    '36': 'Telangana',
    '37': 'Andhra Pradesh',
    '38': 'Ladakh',
    '97': 'Other Territory',
    '99': 'Centre Jurisdiction',
});

const KNOWN_STATE_NAMES = new Map(
    Object.values(GST_STATE_CODES).map(name => [name.toLowerCase(), name])
);

export function stateNameFromGstin(gstin) {
    const code = String(gstin ?? '').trim().slice(0, 2);
    if (!/^\d{2}$/.test(code)) return '';
    return GST_STATE_CODES[code] || '';
}

export function stateNameFromAddress(address) {
    const text = String(address ?? '').trim();
    if (!text) return '';
    const parts = text.split(/[,\n]+/).map(part => part.trim()).filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
        const found = KNOWN_STATE_NAMES.get(parts[i].toLowerCase());
        if (found) return found;
    }
    return '';
}

export function resolvePartyStateName(record) {
    if (!record) return '';
    const explicit = cleanTallyText(record.state || record.party_state || record.place_of_supply || '');
    if (explicit) return explicit;
    return stateNameFromGstin(record.gstin || record.gst_number || record.party_gstin)
        || stateNameFromAddress(record.address || record.party_address);
}

export function resolvePartyStateKey(record) {
    if (!record) return '';
    const gstin = String(record.gstin || record.gst_number || record.party_gstin || '').trim();
    const code = gstin.slice(0, 2);
    if (/^\d{2}$/.test(code)) {
        return GST_STATE_CODES[code] ? GST_STATE_CODES[code].toLowerCase() : code;
    }
    const state = resolvePartyStateName(record);
    return state ? state.toLowerCase() : '';
}
