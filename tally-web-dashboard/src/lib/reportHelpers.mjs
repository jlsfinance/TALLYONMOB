const MS_PER_DAY = 86400000;

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export function normalizePartyName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function collectGroupHierarchy(groups = [], rootName = '') {
  const normalizedRoot = normalizePartyName(rootName);
  const visited = new Set();
  if (!normalizedRoot) return visited;

  const childrenByParent = new Map();
  for (const group of groups || []) {
    const name = normalizePartyName(group?.name);
    const parent = normalizePartyName(group?.parent_group);
    if (!name || !parent) continue;
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
    childrenByParent.get(parent).push(name);
  }

  const queue = [normalizedRoot];
  visited.add(normalizedRoot);
  while (queue.length > 0) {
    const current = queue.shift();
    const children = childrenByParent.get(current) || [];
    for (const child of children) {
      if (!visited.has(child)) {
        visited.add(child);
        queue.push(child);
      }
    }
  }
  return visited;
}

export function isLedgerInPartyGroup(ledger, reportType, groupSet) {
  const p1 = normalizePartyName(ledger?.parent);
  const p2 = normalizePartyName(ledger?.parent_group);
  if (groupSet && groupSet.size > 0) {
    if ((p1 && groupSet.has(p1)) || (p2 && groupSet.has(p2))) {
      return true;
    }
  }
  // Fallback when ledger_groups hierarchy was not synced yet
  if (!groupSet || groupSet.size <= 1) {
    const keyword = reportType === 'payable' ? 'creditor' : 'debtor';
    return (p1 && p1.includes(keyword)) || (p2 && p2.includes(keyword));
  }
  return false;
}

export const AGE_BUCKET_RANGES = [
  { id: 'current', min: 0, max: 30 },
  { id: '31-60', min: 31, max: 60 },
  { id: '61-90', min: 61, max: 90 },
  { id: '91-120', min: 91, max: 120 },
  { id: '120+', min: 121, max: Infinity },
];

/**
 * Computes exact calendar YYYY-MM-DD start and end dates for a 'YYYY-MM' month
 * without using toISOString() (which shifts dates backward in UTC+ timezones like IST).
 */
export function getGstMonthDateRange(period) {
  const match = String(period || '').trim().match(/^(\d{4})-(\d{1,2})$/);
  const now = new Date();
  let year = match ? Number(match[1]) : now.getFullYear();
  let month = match ? Number(match[2]) : now.getMonth() + 1;

  if (!Number.isInteger(year) || year < 1900 || !Number.isInteger(month) || month < 1 || month > 12) {
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }

  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${dd}`,
  };
}

function parseYmdUtcMs(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  return NaN;
}

const RECEIVABLE_DUE_TYPES = new Set(['sales', 'sales invoice', 'debit note']);
const RECEIVABLE_KNOCKOFF_TYPES = new Set(['receipt', 'credit note']);
const PAYABLE_DUE_TYPES = new Set(['purchase', 'purchase invoice', 'credit note']);
const PAYABLE_KNOCKOFF_TYPES = new Set(['payment', 'debit note']);

/**
 * Calculates FIFO bill-by-bill party aging while carrying forward advance/excess
 * receipts or payments instead of discarding them.
 */
export function calculatePartyAging({ ledger, vouchers = [], reportType = 'receivable', asOnDate }) {
  const buckets = {
    current: 0,
    '31-60': 0,
    '61-90': 0,
    '91-120': 0,
    '120+': 0,
  };

  const isReceivable = reportType === 'receivable';
  const dueTypes = isReceivable ? RECEIVABLE_DUE_TYPES : PAYABLE_DUE_TYPES;
  const knockOffTypes = isReceivable ? RECEIVABLE_KNOCKOFF_TYPES : PAYABLE_KNOCKOFF_TYPES;

  const asOnMs = parseYmdUtcMs(asOnDate);
  const openingBal = Number(ledger?.opening_balance) || 0;
  const openingDue = isReceivable
    ? (openingBal > 0 ? openingBal : 0)
    : (openingBal < 0 ? Math.abs(openingBal) : 0);
  let unadjustedAdvance = isReceivable
    ? (openingBal < 0 ? Math.abs(openingBal) : 0)
    : (openingBal > 0 ? openingBal : 0);

  const unpaidVouchers = [];
  if (openingDue > 0) {
    unpaidVouchers.push({
      id: '__opening__',
      voucher_type: 'Opening Balance',
      amount: openingDue,
      age: 999,
    });
  }

  const sortedVouchers = [...(vouchers || [])].sort((a, b) => {
    const da = String(a?.voucher_date || '').slice(0, 10);
    const db = String(b?.voucher_date || '').slice(0, 10);
    if (da !== db) return da < db ? -1 : 1;
    const ia = String(a?.id || '');
    const ib = String(b?.id || '');
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  });

  for (const v of sortedVouchers) {
    let amount = Math.abs(Number(v?.total_amount) || 0);
    if (amount <= 0) continue;

    const vType = String(v?.voucher_type || '').trim().toLowerCase();
    const vMs = parseYmdUtcMs(v?.voucher_date);
    const rawAge = Number.isFinite(asOnMs) && Number.isFinite(vMs)
      ? Math.floor((asOnMs - vMs) / MS_PER_DAY)
      : 0;
    const age = Math.max(0, rawAge);

    if (dueTypes.has(vType)) {
      if (unadjustedAdvance > 0) {
        const used = Math.min(amount, unadjustedAdvance);
        amount = round2(amount - used);
        unadjustedAdvance = round2(unadjustedAdvance - used);
      }
      if (amount > 0) {
        unpaidVouchers.push({ ...v, amount, age });
      }
    } else if (knockOffTypes.has(vType)) {
      let remaining = amount;
      for (const uv of unpaidVouchers) {
        if (remaining <= 0) break;
        if (uv.amount <= 0) continue;
        const knockOff = Math.min(uv.amount, remaining);
        uv.amount = round2(uv.amount - knockOff);
        remaining = round2(remaining - knockOff);
      }
      if (remaining > 0) {
        unadjustedAdvance = round2(unadjustedAdvance + remaining);
      }
    }
  }

  const activeUnpaid = unpaidVouchers.filter((v) => v.amount > 0);
  for (const v of activeUnpaid) {
    const clampedAge = Math.max(0, Number(v.age) || 0);
    const bucket = AGE_BUCKET_RANGES.find((b) => clampedAge >= b.min && clampedAge <= b.max) || AGE_BUCKET_RANGES[4];
    buckets[bucket.id] = round2(buckets[bucket.id] + v.amount);
  }

  const total = round2(Object.values(buckets).reduce((sum, val) => sum + val, 0));
  return {
    buckets,
    total,
    advance: round2(unadjustedAdvance),
    unpaidVouchers: activeUnpaid,
  };
}
