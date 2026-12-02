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
