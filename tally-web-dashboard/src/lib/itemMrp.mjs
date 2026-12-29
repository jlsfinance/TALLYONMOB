export function itemMrp(stock) {
    const raw = stock?.raw_data ?? stock;
    const rate = Number(raw?.mrp_rate ?? stock?.mrp_rate);
    const editable = raw?.allow_mrp_modification === true;
    return {mrp_rate:Number.isFinite(rate) && rate>0 ? rate : undefined,
        allow_mrp_modification:editable, mrp_modified:false};
}

export function lineMrp(line, stock) {
    const master = itemMrp(stock);
    return {...master, mrp_rate:itemMrp(line).mrp_rate ?? master.mrp_rate,
        mrp_modified:line?.mrp_modified===true};
}

// Read only posted Tally sales. Master IDs are strings, so ordering them in
// PostgREST would place 99 after 100 on a busy invoice date.
export async function lastSaleMrp(db,company,name,date,kinds,signal) {
    const size=25;
    let best=null;
    for(let start=0; ;start+=size) {
        const {data,error}=await db.from('vouchers')
            .select('id,voucher_date,master_id,created_at,voucher_stock_entries!inner(mrp:raw_data->>mrp_rate,line_index:raw_data->>line_index)')
            .eq('company_id',company).eq('voucher_stock_entries.company_id',company)
            .eq('voucher_stock_entries.stock_item_name',name)
            .eq('voucher_stock_entries.is_deleted',false)
            .not('voucher_stock_entries.raw_data->>mrp_rate','is',null)
            .in('voucher_type',kinds).lte('voucher_date',date)
            .eq('is_deleted',false).not('is_cancelled','is',true).not('is_optional','is',true)
            .order('voucher_date',{ascending:false}).order('created_at',{ascending:false})
            .order('id').range(start,start+size-1).abortSignal(signal);
        if(error) throw error;
        for(const sale of data) {
            if(best && best.date!==sale.voucher_date) return best;
            const prices=orderedStockLines(sale.voucher_stock_entries).map(line=>Number(line.mrp))
                .filter(rate=>Number.isFinite(rate) && rate>0);
            if(!prices.length) continue;
            const id=Number(sale.master_id)||0;
            if(!best || id>best.id) best={id,date:sale.voucher_date,rate:prices.at(-1)};
        }
        if(data.length<size) return best;
    }
}

export function applyLastMrp(line,last) {
    if (!last || line.mrp_modified) return line;
    // A locked item must retain its master price when pushed to Tally.
    if (!line.allow_mrp_modification && last.rate!==line.mrp_rate)
        return {...line,previous_mrp:last.rate};
    return {...line,mrp_rate:last.rate,mrp_modified:last.rate!==line.mrp_rate,
        mrp_from_sale:last.date};
}

// PostgREST does not guarantee the insertion order of child rows.
export function orderedStockLines(rows) {
    const index=row=>Number(row.line_index ?? row.raw_data?.line_index);
    if(!rows?.length || !rows.every(row=>Number.isInteger(index(row)))) return rows;
    return [...rows].sort((a,b)=>index(a)-index(b));
}
