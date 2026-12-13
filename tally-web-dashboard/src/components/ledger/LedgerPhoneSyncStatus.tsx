import { useState } from 'react';
import toast from 'react-hot-toast';
import type { LedgerPhoneUpdate } from '@/hooks/useLedgerPhoneUpdates';

interface Props {
    inline?: boolean;
    update: LedgerPhoneUpdate | null;
    onRetry?: (update: LedgerPhoneUpdate) => Promise<void>;
}

export function LedgerPhoneSyncStatus({ update, onRetry, inline = false }: Props) {
    const [retrying, setRetrying] = useState(false);
    const [retryError, setRetryError] = useState('');
    if (!update) return null;

    const retry = async () => {
        if (retrying || !onRetry) return;
        setRetryError('');
        setRetrying(true);
        try {
            await onRetry(update);
            if (!inline) toast.success('Queued for Tally sync retry');
        } catch (error) {
            const message = (error as Error)?.message || 'Could not queue retry';
            if (inline) setRetryError(message);
            else toast.error(message);
        } finally {
            setRetrying(false);
        }
    };

    const queueFailed = update.status === 'queue_failed';
    const failed = update.status === 'failed' || queueFailed;
    const synced = update.status === 'synced';
    const rawError = retryError || update.error_message || '';
    const error = rawError.includes('LEDGER_PHONE_UPDATE') && rawError.toLowerCase().includes('supported')
        ? 'Update PC Connector to v3.2.43+ and tap Retry.' : rawError;
    const label = queueFailed ? 'Saved in app · Tally sync not queued'
        : failed ? 'Tally sync failed' : synced ? 'Synced to Tally' : 'Syncing to Tally';
    const colors = failed ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25'
        : synced ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
            : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25';

    return (
        <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
                <span role="status" className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${colors}`}>
                    {label}
                </span>
                {failed && (queueFailed || update.id) && onRetry && (
                    <button type="button" onClick={() => void retry()} disabled={retrying}
                        className="min-h-9 rounded-lg border border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--on-surface)] disabled:opacity-50">
                        {retrying ? 'Retrying…' : 'Retry'}
                    </button>
                )}
            </div>
            {failed && error && <p className="break-words text-xs text-rose-700 dark:text-rose-300">{error}</p>}
        </div>
    );
}
