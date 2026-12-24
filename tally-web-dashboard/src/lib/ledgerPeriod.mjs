import {loadFamilies, familyOf} from './voucherFamilies.mjs';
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
  const ids = [...new Set(vouchers.filter(v => /sale|delivery|purchase|receipt note/i.test(familyOf(v))).map(v => v.id))];
  const stockEntries = await readBatches(ids, chunk => readAllPages(() =>
    db.from('voucher_stock_entries').select('voucher_id,stock_item_name,quantity,unit,rate,amount')
      .eq('company_id', companyId).eq('is_deleted', false).in('voucher_id', chunk).order('id')));
  const covered = new Set(stockEntries.map(row => row.voucher_id));
  const fallback = await readBatches(ids.filter(id => !covered.has(id)), chunk =>
    db.from('vouchers').select('id,raw_data').eq('company_id', companyId).eq('is_deleted', false).in('id', chunk));
  return { stockEntries, rawById: new Map(fallback.map(row => [row.id, row.raw_data])) };
}

const ledgerVoucherFields = 'id,voucher_date,voucher_number,voucher_type,total_amount,grand_total,is_cancelled,is_optional,party_name';
const compareLedgerVouchers = (a,b) => a.voucher_date.localeCompare(b.voucher_date) || a.id.localeCompare(b.id);

export async function loadLedgerHistory(db, companyId, ledgerName) {
  // Escape LIKE metacharacters while matching the full ledger name case-insensitively.
  const exactName = ledgerName.replace(/[\\%_]/g, '\\$&');
  const vouchersQuery = () => db.from('vouchers').select(ledgerVoucherFields).eq('company_id', companyId)
    .eq('is_deleted', false).order('id');
  const [entries, primary, types] = await Promise.all([
    readAllPages(() => db.from('voucher_ledger_entries').select('id,voucher_id,amount,is_debit')
      .eq('company_id', companyId).eq('is_deleted', false).ilike('ledger_name', exactName).order('id')),
    readAllPages(() => vouchersQuery().ilike('party_name', exactName)),
    loadFamilies(db, companyId),
  ]);
  if (entries.error || primary.error) throw entries.error || primary.error;
  const vouchers = new Map(primary.data.map(row => [row.id, row]));
  const linked = [...new Set(entries.data.map(row => row.voucher_id))].filter(id => id && !vouchers.has(id));
  const additional = await readBatches(linked, chunk => vouchersQuery().in('id', chunk));
  for (const row of additional) vouchers.set(row.id, row);
  const ordered = [...vouchers.values()].sort(compareLedgerVouchers);
  return { vouchers: ordered.map(types.classify), entries: entries.data };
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

// Only simple literal names go into PostgREST's OR expression. Other names
// continue through the individual escaped lookup above.
export function canBatchLedger(party) {
  return !!party.name && !party.is_pending_create && /^[0-9a-f-]{36}$/i.test(party.id)
    && /^[\p{L}\p{N}\p{M} .&+/-]{1,80}$/u.test(party.name) && party.name.trim() !== '';
}

export async function readVisibleLedgers(db, companyId, parties) {
  const eligible = parties.filter(canBatchLedger).slice(0, 8);
  if (!eligible.length) return [];
  const names = [...new Set(eligible.map(p => p.name))];
  const filter = column => names.map(name => column + '.ilike."' + name + '"').join(',');
  const base = (table, fields, column) => db.from(table).select(fields, {count:'exact'})
    .eq('company_id',companyId).eq('is_deleted',false).or(filter(column)).limit(600);
  const [masters, entries, vouchers] = await Promise.all([
    db.from('ledgers').select('*').eq('company_id',companyId).eq('is_deleted',false)
      .in('id',eligible.map(p => p.id)),
    base('voucher_ledger_entries','id,voucher_id,amount,is_debit,ledger_name','ledger_name'),
    base('vouchers',ledgerVoucherFields,'party_name'),
  ]);
  if (masters.error) return [];
  // A full page may be a truncated response. Never publish a partial statement.
  const complete = [entries,vouchers].every(r => !r.error && r.count === r.data?.length);
  return masters.data.map(master => {
    const name = master.name.toLowerCase();
    if (!complete || !names.includes(master.name)) return {master};
    const lines = entries.data.filter(e => e.ledger_name.toLowerCase() === name);
    const rows = vouchers.data.filter(v => v.party_name.toLowerCase() === name);
    const ids = new Set(rows.map(v => v.id));
    // A bank / indirect ledger can have lines on another party's voucher.
    // Leave those to the normal linked-voucher loader.
    if (lines.some(e => !ids.has(e.voucher_id))) return {master};
    return {master, history:{entries:lines, vouchers:rows.sort(compareLedgerVouchers)}};
  });
}

export function adjacentLedgerYear(from, direction) {
  const start = Number(from.slice(0,4)) - (Number(from.slice(5,7)) < 4 ? 1 : 0) + direction;
  return { from: start + '-04-01', to: (start + 1) + '-03-31' };
}
