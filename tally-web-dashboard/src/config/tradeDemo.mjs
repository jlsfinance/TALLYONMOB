// Whole units, integer paise. The demo never calls Tally or a customer account.
export function orderPreview(qty, rate, receipt = '0') {
    if (!/^[1-9]\d?$/.test(qty) || Number(qty)>40) return {error:'Choose 1 to 40 rolls from available stock.'}
    const paise = text=>/^\d{1,8}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text)*100) : NaN
    const price=paise(rate)
    if (!(price>0) || price>100000000) return {error:'Enter a price between ₹0.01 and ₹10,00,000.'}
    const bill=Number(qty)*price, paid=paise(receipt)
    if (!Number.isFinite(paid) || paid>bill) return {error:'Enter a receipt between zero and the bill total.'}
    return {bill,paid,due:bill-paid,remaining:40-Number(qty)}
}

export function demoBooking(day,time,now=new Date()) {
    if(!/^\d{4}-\d\d-\d\d$/.test(day) || !['10:30','12:00','15:00','17:00'].includes(time)) return null
    const slot=new Date(day+'T'+time+':00+05:30')
    if(!Number.isFinite(slot.getTime()) || slot.toISOString().slice(0,10)!==day ||
        slot.getUTCDay()===0 || slot<=now) return null
    return 'could we schedule a demo on '+day+' at '+time+' IST? Please confirm availability.'
}
