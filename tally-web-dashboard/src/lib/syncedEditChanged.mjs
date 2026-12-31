// Only compare successful reads of the same company and voucher.
export function syncedEditChanged(previous, next) {
  if (!previous) return false;
  const old = new Map(previous.map(row => [row.id, row]));
  return next.some(row => {
    if (row.status !== 'synced') return false;
    const before = old.get(row.id);
    if (!before) return !previous.length || row.created_at >= previous[0].created_at;
    return before.status !== 'synced' || before.synced_at !== row.synced_at;
  });
}
