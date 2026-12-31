// Keep customer data, query URLs and access tokens out of diagnostics.
export function transientInvoiceError(error) {
    const status = Number(error?.status || error?.statusCode || error?.code);
    if (status >= 400) return [408,425,429,500,502,503,504].includes(status);
    return error?.name !== 'AbortError' &&
        /failed to fetch|networkerror|network request failed|load failed|offline|timed? ?out|timeout|ECONNRESET|ETIMEDOUT|PGRST003|57014/i
            .test([error?.message,error?.code,error?.name].join(' '));
}

export async function invoiceRead(stage, read, active, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    for (let attempt=0; ; attempt++) {
        if (!active()) throw new DOMException('Invoice closed','AbortError');
        try {
            const result = await read();
            if (result?.error) throw Object.assign(new Error(result.error.message), {
                code: result.error.code, status: result.status || result.error.status
            });
            return result;
        } catch (error) {
            const temporary = transientInvoiceError(error);
            if (!active()) throw error;
            console.warn('Invoice read failed', {stage, attempt:attempt+1, temporary,
                status:Number(error?.status)||undefined,
                code:/^(?:[A-Z0-9_]{2,24})$/.test(error?.code || '') ? error.code : error?.name || 'RequestError'});
            if (!temporary || attempt >= 3) throw error;
            await wait(400 * 2 ** attempt);
        }
    }
}

export function recentPreview(state, now=Date.now()) {
    return state && !state.isInvalidated && now-state.dataUpdatedAt<300000 ? state.data : null;
}

export function verifyPreview(voucher, company, items, ledgers, accounting) {
    const total = voucher.grand_total ?? voucher.total_amount ?? voucher.net_amount;
    const numeric = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value));
    if (!company?.name || !voucher.voucher_date || !numeric(total) ||
        (accounting ? ledgers.length < 2 || ledgers.some(l=>!l.ledger_name || !numeric(l.amount))
                    : !items.length || items.some(i=>i.stock_item_name==='Amount (details unavailable)' || !numeric(i.amount) || !numeric(i.quantity) || !numeric(i.rate))) ||
        (Number(voucher.item_count)>0 && Number(voucher.item_count)!==items.length)) {
        throw Object.assign(new Error('Incomplete invoice'),{code:'INCOMPLETE_INVOICE'});
    }
}
