import { readAllPages } from './readAllPages.mjs';

export function calculateLedgerPeriod(vouchers, entries, masterOpening, from, to = '9999-12-31', masterClosing = null) {
  const entriesByVoucher = new Map();
  for (const entry of entries) {
    if (!entriesByVoucher.has(entry.voucher_id)) entriesByVoucher.set(entry.voucher_id, []);
    entriesByVoucher.get(entry.voucher_id).push(entry);
  }
  let opening = Number(masterOpening);
  let openingVerified = masterOpening != null && Number.isFinite(opening);
  if (!openingVerified) opening = 0;
  let debitTotal = 0;
  let creditTotal = 0;
  let historyNet = 0;
  let historyComplete = true;
  const transactions = [];
  const unknown = [];
  for (const voucher of vouchers) {
    if (voucher.is_deleted || voucher.is_cancelled || voucher.is_optional) continue;
    const rows = entriesByVoucher.get(voucher.id) ?? [];
    const complete = rows.length > 0 && rows.every(row =>
      typeof row.is_debit === 'boolean' && row.amount != null && Number.isFinite(Number(row.amount)));
    const date = voucher.voucher_date.slice(0, 10);
    const beforePeriod = date < from;
    if (!complete) {
      historyComplete = false;
      if (date <= to) unknown.push(voucher);
      if (beforePeriod) openingVerified = false;
    }
    const verifiedRows = rows.filter(row => typeof row.is_debit === 'boolean' && row.amount != null && Number.isFinite(Number(row.amount)));
    const debit = verifiedRows.filter(row => row.is_debit).reduce((sum, row) => sum + Math.round(Math.abs(Number(row.amount)) * 100), 0) / 100;
    const credit = verifiedRows.filter(row => !row.is_debit).reduce((sum, row) => sum + Math.round(Math.abs(Number(row.amount)) * 100), 0) / 100;
    historyNet += debit - credit;
    if (beforePeriod) {
      opening += debit - credit;
    } else if (date <= to) {
      debitTotal += debit;
      creditTotal += credit;
      transactions.push({ ...voucher, ledgerDebit: debit, ledgerCredit: credit, ledgerEntries: verifiedRows });
    }
  }
  const money = value => Math.round(value * 100) / 100;
  const masterMismatch = masterClosing != null && historyComplete &&
    money(Number(masterOpening) + historyNet) !== money(Number(masterClosing));
  if (masterMismatch || (!historyComplete && masterClosing != null)) openingVerified = false;
  return { opening: money(opening), openingVerified, debitTotal: money(debitTotal), creditTotal: money(creditTotal),
    closing: money(opening + debitTotal - creditTotal), transactions, unknown, masterMismatch, historyComplete, reconciliationGap: masterClosing == null ? null : money(Number(masterOpening) + historyNet - Number(masterClosing)) };
}

export async function loadLedgerPeriod(db, companyId, ledgerName, masterOpening, from, to, masterClosing = null, syncedAt = null) {
  const { vouchers, entries } = await loadLedgerHistory(db, companyId, ledgerName);
  return reconcileLedgerPeriod(vouchers, entries, masterOpening, from, to, masterClosing, syncedAt);
}

// Keep REST URLs short and cap concurrent requests even for large bank accounts.
async function readBatches(ids, read) {
  const rows = [];
  for (let offset = 0; offset < ids.length; offset += 225) {
    const requests = [];
    for (let i = offset; i < Math.min(offset + 225, ids.length); i += 75) {
      requests.push(read(ids.slice(i, i + 75)));
    }
    for (const { data, error } of await Promise.all(requests)) {
      if (error) throw error;
      rows.push(...(data ?? []));
    }
  }
  return rows;
}

export async function loadLedgerItems(db, companyId, vouchers) {
  const ids = [...new Set(vouchers.filter(v => /sale|delivery|purchase|receipt note/i.test(v.voucher_type)).map(v => v.id))];
  const stockEntries = await readBatches(ids, chunk => readAllPages(() =>
    db.from('voucher_stock_entries').select('voucher_id,stock_item_name,quantity,unit,rate,amount')
      .eq('company_id', companyId).eq('is_deleted', false).in('voucher_id', chunk).order('id')));
  const covered = new Set(stockEntries.map(row => row.voucher_id));
  const fallback = await readBatches(ids.filter(id => !covered.has(id)), chunk =>
    db.from('vouchers').select('id,raw_data').eq('company_id', companyId).eq('is_deleted', false).in('id', chunk));
  return { stockEntries, rawById: new Map(fallback.map(row => [row.id, row.raw_data])) };
}

export async function loadLedgerHistory(db, companyId, ledgerName) {
  // Escape LIKE metacharacters while matching the full ledger name case-insensitively.
  const exactName = ledgerName.replace(/[\\%_]/g, '\\$&');
  const vouchersQuery = () => db.from('vouchers').select('id,voucher_date,voucher_number,voucher_type,total_amount,grand_total,is_cancelled,is_optional,party_name').eq('company_id', companyId)
    .eq('is_deleted', false).order('id');
  const [entries, primary] = await Promise.all([
    readAllPages(() => db.from('voucher_ledger_entries').select('id,voucher_id,amount,is_debit')
      .eq('company_id', companyId).eq('is_deleted', false).ilike('ledger_name', exactName).order('id')),
    readAllPages(() => vouchersQuery().ilike('party_name', exactName)),
  ]);
  if (entries.error || primary.error) throw entries.error || primary.error;
  const vouchers = new Map(primary.data.map(row => [row.id, row]));
  const linked = [...new Set(entries.data.map(row => row.voucher_id))].filter(id => id && !vouchers.has(id));
  const additional = await readBatches(linked, chunk => vouchersQuery().in('id', chunk));
  for (const row of additional) vouchers.set(row.id, row);
  const ordered = [...vouchers.values()].sort((a, b) =>
    a.voucher_date.localeCompare(b.voucher_date) || a.id.localeCompare(b.id));
  return { vouchers: ordered, entries: entries.data };
}

// Fiscal-year estimates stay provisional unless movements reconcile to Tally.
export function reconcileLedgerPeriod(ordered, entries, opening, from, to, closing, syncedAt) {
  const history = calculateLedgerPeriod(ordered, entries, opening, from, to, closing);
  if (opening == null || closing == null || !syncedAt || history.openingVerified && !history.unknown.length) return history;
  const date = new Date(syncedAt);
  if (!Number.isFinite(date.getTime())) return history;
  const start = (date.getUTCFullYear() - (date.getUTCMonth() < 3 ? 1 : 0)) + '-04-01';
  if (from < start || !ordered.some(v => v.voucher_date < start)) return history;
  const fy = calculateLedgerPeriod(ordered.filter(v => v.voucher_date >= start), entries, opening, from, to, closing);
  // Keep the candidate visible as provisional when the fiscal books differ.
  if (!fy.historyComplete || fy.masterMismatch) fy.openingVerified = false;
  return { ...fy, fiscalAnchor: start };
}
