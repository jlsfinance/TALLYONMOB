export type MrpLine = {mrp_rate?:number; allow_mrp_modification?:boolean; mrp_modified?:boolean; previous_mrp?:number; mrp_from_sale?:string; mrp_loading?:boolean; mrp_error?:boolean};

export function ItemMrp({line,change}:{line:MrpLine;change:(rate:number)=>void}) {
    if (line.mrp_loading && !line.allow_mrp_modification) return <small>Checking last MRP…</small>;
    return <label className="block text-xs font-semibold text-[var(--text-muted)]">
        MRP (₹)
        <input type="number" inputMode="decimal" min="0.01" step="0.01" aria-label="MRP"
            placeholder={line.allow_mrp_modification ? "Enter MRP" : "Not set"} readOnly={!line.allow_mrp_modification} value={line.mrp_rate || ''}
            onChange={event=>change(Number(event.target.value))}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-base text-[var(--on-surface)]"/>
        <small className="block mt-1 font-normal">
            {line.mrp_loading ? 'Checking last MRP…' : line.previous_mrp ?
                'Previous MRP '+line.previous_mrp.toFixed(2)+' · Locked in Tally' :
                line.mrp_from_sale ? 'Last sale · '+line.mrp_from_sale :
                line.mrp_modified ? 'This invoice only' : line.allow_mrp_modification ? 'Stock item' : 'Locked in Tally'}
        </small>
    </label>;
}
