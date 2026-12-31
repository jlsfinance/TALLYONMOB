import { useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

import { syncedEditChanged } from "@/lib/syncedEditChanged.mjs";

export function VoucherEditHistory({ onSynced, companyId, voucherId, voucherGuid, compact = false }: { onSynced?: () => void; companyId?: string; voucherId?: string; voucherGuid?: string; compact?: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    let loading = false;
    let previous: any[] | undefined;
    let refreshTimer: number | undefined;
    const load = async () => {
      if (loading || !companyId || !voucherId || document.hidden) return;
      const identities = [
        /^[a-f\d-]{36}$/i.test(voucherId) ? `id.eq.${voucherId},voucher_data->>original_voucher_id.eq.${voucherId}` : '',
        voucherGuid && /^[a-f\d-]+$/i.test(voucherGuid) ? `voucher_data->>tally_guid.eq.${voucherGuid}` : ''
      ].filter(Boolean).join(',');
      if (!identities) return;
      loading = true;
      try {
        const { data, error: queryError } = await supabase.from('pending_transactions')
          .select('id,status,created_at,updated_at,synced_at,error_message,voucher_data')
          .eq('company_id', companyId).eq('transaction_type', 'VOUCHER_EDIT')
          .or(identities).order('created_at', { ascending: false }).limit(20);
        if (!alive) return;
        setError(Boolean(queryError));
        if (queryError) return;
        const next = data || [];
        if (onSynced && syncedEditChanged(previous, next)) {
          // Allow the connector to finish writing the invoice lines after the queue update.
          window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(onSynced, 2000);
        }
        previous = next;
        setRows(next);
      } catch { if (alive) setError(true); }
      finally { loading = false; }
    };
    setRows([]); setError(false); setOpen(false);
    void load();
    const timer = window.setInterval(load, 10000);
    window.addEventListener('focus', load);
    return () => { alive = false; window.clearTimeout(refreshTimer); clearInterval(timer); window.removeEventListener('focus', load); };
  }, [companyId, voucherId, voucherGuid, onSynced]);

  if (!rows.length && !error) return null;

  const hasFailed = rows.some((r) => r.status === 'failed');
  const hasPending = rows.some((r) => r.status === 'pending' || r.status === 'processing');
  const pillClasses = hasFailed
    ? 'bg-rose-500/10 text-rose-600 border-rose-500/30 dark:text-rose-400'
    : hasPending
      ? 'bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300'
      : 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300';
  const pillLabel = hasFailed ? 'Edit failed' : hasPending ? 'Edit syncing' : 'Edit history';

  const historyList = (
    <div className="space-y-2.5">
      {error && <p role="status" className="text-xs text-[var(--text-muted)]">Edit status could not refresh. Please retry when connected.</p>}
      {rows.map(row => {
        const audit = row.voucher_data?.edit_audit;
        const synced = row.status === 'synced';
        const failed = row.status === 'failed';
        const needsReview = row.status === 'processing' && Date.now() - Date.parse(row.updated_at || row.created_at) > 15 * 60 * 1000;
        return <details key={row.id} open={row.status !== 'synced' || rows.length === 1} className="rounded-xl border border-[var(--border)] bg-[var(--surface-container-low)] p-2.5">
          <summary className="cursor-pointer text-xs font-semibold">
            <span className={synced ? 'text-emerald-600 dark:text-emerald-400' : failed ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}>
              {synced ? 'Edited in Tally via Syncora' : failed ? 'Edit failed — not confirmed in Tally' : needsReview ? 'Check this edit in Tally before retrying' : row.status === 'processing' ? 'Edit syncing to Tally' : 'Edited on website — waiting for Tally sync'}
            </span>
            <span className="block mt-0.5 text-[11px] font-normal text-[var(--text-muted)]">{new Date(audit?.edited_at || row.created_at).toLocaleString()} {audit?.edited_by && `· ${audit.edited_by}`}</span>
          </summary>
          {synced && row.synced_at && <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">Synced {new Date(row.synced_at).toLocaleString()}</p>}
          {row.error_message && <p className="mt-1.5 text-xs text-rose-500">{row.error_message}</p>}
          {audit?.changes?.length ? <div className="mt-2 overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]"><th className="p-1.5">Field</th><th className="p-1.5">Original</th><th className="p-1.5">Your edit</th></tr></thead><tbody>{audit.changes.map((change: any) => <tr key={change.field} className="border-t border-[var(--border)]"><th className="p-1.5 align-top font-medium">{change.label}</th><td className="p-1.5 align-top whitespace-pre-wrap break-words">{change.before}</td><td className="p-1.5 align-top whitespace-pre-wrap break-words">{change.after}</td></tr>)}</tbody></table></div> : <p className="mt-1.5 text-xs text-[var(--text-muted)]">This older request has no stored before/after snapshot.</p>}
        </details>;
      })}
    </div>
  );

  if (compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`print:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold leading-tight whitespace-nowrap cursor-pointer transition-opacity hover:opacity-85 ${pillClasses}`}
          title="View Syncora edit history"
          aria-expanded={open}
        >
          <History size={11} />
          <span>{pillLabel}{rows.length > 1 ? ` (${rows.length})` : ''}</span>
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-[74] bg-black/25 print:hidden" onClick={() => setOpen(false)} />
            <section
              className="fixed z-[75] left-3 right-3 md:left-auto md:right-6 top-14 md:top-16 md:w-[440px] max-h-[75dvh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl p-3.5 text-[var(--on-surface)] print:hidden"
              role="dialog"
              aria-label="Syncora edit history"
            >
              <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[var(--border)]">
                <div className="flex items-center gap-1.5">
                  <History size={14} className="text-[var(--primary)]" />
                  <h2 className="font-bold text-xs uppercase tracking-wider">Syncora edit history</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1 rounded-lg hover:bg-[var(--surface-variant)] text-[var(--text-muted)]"
                  aria-label="Close edit history"
                >
                  <X size={14} />
                </button>
              </div>
              {historyList}
            </section>
          </>
        )}
      </>
    );
  }

  return <section className="print:hidden my-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text-primary)]" aria-label="Syncora edit history">
    <h2 className="font-bold text-xs uppercase tracking-wider mb-2">Syncora edit history</h2>
    {historyList}
  </section>;
}
