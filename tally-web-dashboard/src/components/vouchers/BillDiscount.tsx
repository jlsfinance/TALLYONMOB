type Props = {
    percent: number;
    amount: number;
    onChange: (value: number) => void;
    compact?: boolean;
};

export function BillDiscount({percent, amount, onChange, compact}: Props) {
    const invalid = percent > 100;
    return <label className={compact ? 'block w-24' : 'block text-xs font-semibold text-[var(--text-muted)]'}>
        <span className="flex items-center gap-1 justify-between flex-wrap">
            <span className={compact ? 'text-[10px] uppercase font-bold' : ''}>{compact ? 'Discount %' : 'Bill discount %'} <span className="font-normal">after tax</span></span>
            <span aria-live="polite" className={invalid ? 'text-xs text-red-500' : 'text-xs tabular-nums font-semibold text-[var(--entry-tint)]'}>
                {invalid ? 'Max 100%' : amount > 0 ? '-\u20b9' + amount.toFixed(2) : ''}
            </span>
        </span>
        <input type="number" aria-label="Bill discount (%)" aria-invalid={invalid} min="0" max="100"
            inputMode="decimal" step="any" placeholder="0" value={percent || ''}
            onChange={e=>onChange(Math.abs(Number(e.target.value) || 0))}
            className="mt-1 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--on-surface)] p-2 text-base"/>
    </label>;
}
