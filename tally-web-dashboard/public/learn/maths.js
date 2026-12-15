export function tax(amount,rate,inclusive) {
    const taxable = inclusive ? Math.round(amount*100/(100+rate)) : amount
    const gst = inclusive ? amount-taxable : Math.round(amount*rate/100)
    return {taxable,gst,total:taxable+gst}
}
export function words(paise) {
    const low='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
    const tens='- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
    const say=n=>{
        if(n<20)return low[n]
        if(n<100)return tens[Math.floor(n/10)]+(n%10?' '+low[n%10]:'')
        for(const [step,name] of [[10000000,'crore'],[100000,'lakh'],[1000,'thousand'],[100,'hundred']]){
            if(n>=step)return say(Math.floor(n/step))+' '+name+(n%step?' '+say(n%step):'')
        }
    }
    const n=Math.floor(paise/100),fraction=paise%100
    return 'Indian '+(n===1?'rupee ':'rupees ')+say(n)+(fraction?' and '+say(fraction)+(fraction===1?' paisa':' paise'):'')+' only'
}
export const simpleInterest=(paise,rate,days)=>Math.round(paise*rate*days/36500)
export function upi(id,name,paise){
    if(!/^[a-z0-9._-]{2,100}@[a-z0-9]{2,50}$/i.test(id)||!name.trim()||!Number.isSafeInteger(paise)||paise<=0)throw Error('Check the UPI ID, payee and amount.')
    return 'upi://pay?pa='+encodeURIComponent(id)+'&pn='+encodeURIComponent(name.trim())+'&am='+(paise/100).toFixed(2)+'&cu=INR'
}
