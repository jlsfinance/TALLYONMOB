import {discountedLine,reconcileBalance,tax,words,simpleInterest,upi} from './maths.js'
const app=document.querySelector('#workspace')
const tool=location.pathname.split('/').pop()
const currency=p=>'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const escapeText=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const field=(key,label,value='',type='text',attrs='')=>'<label>'+label+'<input required maxlength="100" name="'+key+'" type="'+type+'" value="'+value+'" '+attrs+'></label>'
const num=(key,label,value,max=999999999,step='0.01',min=0)=>field(key,label,value,'number','min="'+min+'" step="'+step+'" max="'+max+'"')
const select=(key,label,choices)=>'<label>'+label+'<select name="'+key+'">'+choices.map(x=>'<option>'+x+'</option>').join('')+'</select></label>'
const date=new Date()
const day=field('day','Date',new Date(date-date.getTimezoneOffset()*60000).toISOString().slice(0,10),'date')
const amount=num('amount','Amount (₹)',10000)
const party=field('party','Party name','Example Traders')
const company=field('company','Your business','Example Supplies')
const reference=field('ref','Reference','INV-104')
const entry=select('kind','Voucher type',['Receipt','Payment','Sales','Purchase','Journal','Contra'])
const note=field('note','Narration','Payment against invoice')
const presets={
    'invoice-discount-gst':num('price','Selling rate per unit (₹)',500,999999)+num('qty','Quantity',2,999,1,1)+num('discount','Discount (%)',10,100)+num('rate','GST (%)',5,100)+select('mode','Selling rate',['Excluding GST','Including GST']),
    'ledger-balance-check':num('opening','Opening balance (₹)',8400)+select('side','Opening side',['Dr','Cr'])+num('debit','Period debits (₹)',30000)+num('credit','Period credits (₹)',12000)+num('closing','Reported closing (₹)',26000)+select('endSide','Closing side',['Dr','Cr']),
    'gst-calculator':amount+num('rate','GST rate (%)',18,100)+select('mode','Amount entered',['Excluding GST','Including GST']),
    'amount-to-words':amount,
    'outstanding-interest-calculator':amount+num('rate','Annual interest (%)',12,1000)+num('days','Days outstanding',30,36500,1),
    'payment-reminder-generator':party+company+reference+amount+day+select('lang','Language',['English','Hindi']),
    'upi-qr-code-generator':field('payee','Payee name')+field('id','UPI ID')+num('amount','Amount (₹)',100,999999999,'0.01',0.01),
    'tally-invoice-generator':company+party+reference+day+select('mode','Prices',['Excluding GST','Including GST']),
    'ledger-statement-generator':company+party+num('opening','Opening amount (₹)',0)+select('side','Opening side',['Debit','Credit']),
    'tally-voucher-formats':company+day+reference+entry+field('debit','Debit ledger','Cash')+field('credit','Credit ledger','Example Traders')+amount+note
}
const invoice=tool==='tally-invoice-generator', ledger=tool==='ledger-statement-generator', documentTool=invoice||ledger||tool==='tally-voucher-formats'
const qr=tool==='upi-qr-code-generator', reminder=tool==='payment-reminder-generator'
const lineFields=invoice?field('description','Item','Cotton fabric')+num('qty','Quantity',2,99999,'0.001',0.001)+num('price','Unit price (₹)',500,999999)+num('rate','GST (%)',0,100):day+field('description','Particulars','Sale #104')+select('kind','Side',['Debit','Credit'])+num('value','Amount (₹)',1000)
if(tool==='tally-shortcut-keys'){
    const rows=[...app.querySelectorAll('tbody tr')]
    app.querySelector('input').oninput=e=>{
        const q=e.target.value.toLowerCase().trim()
        rows.forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(q))
        app.querySelector('output').textContent=rows.filter(r=>!r.hidden).length+' matching shortcuts'
    }
}else{
    app.innerHTML='<form autocomplete="off"><div class="fields">'+presets[tool]+'</div><div id="lines"></div>'+
        (invoice||ledger?'<button type="button" id="add">+ Add '+(invoice?'item':'entry')+'</button>':'')+
        '<div class="actions"><button class="primary">'+(documentTool?'Update preview':qr?'Create QR code':reminder?'Write reminder':'Calculate')+'</button><button type="reset">Reset</button></div></form>'+
        '<div role="status" class="output"></div><div id="qr"></div><section id="paper"></section>'+
        '<div class="actions" id="export" hidden><button type="button" class="primary">'+(documentTool?'Print / Save PDF':qr?'Download PNG':'Copy result')+'</button><small id="status"></small></div>'
    const find=s=>app.querySelector(s), form=find('form'), lines=find('#lines'), output=find('.output'), paper=find('#paper'), save=find('#export'), code=find('#qr')
    let revision=0
    function clear(){
        revision++
        output.textContent=paper.textContent=code.textContent=find('#status').textContent=''
        save.hidden=true
    }
    function add(){
        const line=document.createElement('div')
        line.className='fields'
        line.innerHTML=lineFields+'<button type="button">Remove row</button>'
        line.querySelector('button').onclick=()=>{line.remove();refreshLines()}
        lines.append(line)
        refreshLines()
    }
    function refreshLines(){
        for(const b of lines.querySelectorAll('button'))b.disabled=lines.children.length<2
        if(find('#add'))find('#add').disabled=lines.children.length>=100
        clear()
    }
    function makePaper(v) {
        let title='Invoice', body='', total=0
        const t=(heads,records)=>'<div class="table"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+records.map(r=>'<tr>'+r.map(c=>'<td>'+escapeText(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
        const entries=Array.from(lines.children,line=>Object.fromEntries([...line.querySelectorAll('input,select')].map(el=>[el.name,el.value.trim()])))
        if(invoice){
            let base=0, gst=0
            body=t(['Item','Qty','Rate','Taxable','GST','Amount'],entries.map(r=>{
                const part=tax(Math.round(Math.round(+r.price*100)*Number(r.qty)),Number(r.rate),v.mode==='Including GST')
                base+=part.taxable; gst+=part.gst; total+=part.total
                return [r.description,r.qty,currency(Math.round(r.price*100)),currency(part.taxable),r.rate+'% · '+currency(part.gst),currency(part.total)]
            }))+'<p>Taxable '+currency(base)+' · GST '+currency(gst)+'</p>'
        }else if(ledger){
            title='Ledger statement'
            const drcr=n=>currency(Math.abs(n))+(n<0?' Cr':n>0?' Dr':'')
            total=Math.round(v.opening*100)*(v.side==='Credit'?-1:1)
            body='<p>Opening '+drcr(total)+'</p>'+t(['Date','Details','Debit','Credit','Balance'],entries.sort((a,b)=>a.day.localeCompare(b.day)).map(r=>{
                const p=Math.round(+r.value*100), debit=r.kind==='Debit'
                total+=debit?p:-p
                return [r.day,r.description,debit?currency(p):'',debit?'':currency(p),drcr(total)]
            }))+'<h3>Closing '+drcr(total)+'</h3>'
        }else{
            title=v.kind+' voucher'
            total=Math.round(v.amount*100)
            if(v.debit.toLowerCase()===v.credit.toLowerCase())throw Error('Choose different debit and credit ledgers.')
            body=t(['Ledger','Debit','Credit'],[[v.debit,currency(total),''],[v.credit,'',currency(total)]])+'<p>'+escapeText(v.note)+'</p>'
        }
        if(!Number.isSafeInteger(total)||Math.abs(total)>9999999999999)throw Error('Reduce the values to keep the total within the supported range.')
        paper.innerHTML='<hr><h2>'+escapeText(v.company)+'</h2><h3>'+title+' '+escapeText(v.ref||'')+'</h3><p>'+escapeText([v.day,v.party].filter(Boolean).join(' · '))+'</p>'+body+
            (ledger?'':'<h3>Total '+currency(total)+'</h3><p>'+words(total)+'</p>')+
            (invoice?'<small>Simple invoice template. Check required tax details before issuing.</small>':'')
    }
    async function run(){
        clear()
        const version=revision
        if(!form.checkValidity())return
        if([...form.querySelectorAll('input')].some(x=>!x.value.trim())){output.textContent='Complete every field.';return}
        const v=Object.fromEntries([...find('.fields').querySelectorAll('input,select')].map(el=>[el.name,el.value.trim()]))
        const p=Math.round(+v.amount*100)
        try{
            if(documentTool)makePaper(v)
            else if(qr){
                const uri=upi(v.id,v.payee,p)
                const {default:QR}=await import('./qr.js')
                const img=new Image(300,300)
                img.src=await QR.toDataURL(uri,{width:600,margin:4,errorCorrectionLevel:'M'})
                if(version!==revision)return
                img.alt='Payment QR for '+v.id
                code.append(img)
                output.textContent=v.payee+' · '+v.id+' · '+currency(p)+'\nVerify the recipient in your UPI app before sharing. This tool cannot validate an account.'
            }else if(tool==='invoice-discount-gst'){
                const r=discountedLine(Math.round(+v.price*100),+v.qty,+v.discount,+v.rate,v.mode==='Including GST')
                output.textContent='Before discount   '+currency(r.gross)+'\nDiscount   '+currency(r.discount)+'\nTaxable value   '+currency(r.taxable)+'\nGST   '+currency(r.gst)+'\nTotal   '+currency(r.total)
            }else if(tool==='ledger-balance-check'){
                const signed=(n,side)=>Math.round(+n*100)*(side==='Cr'?-1:1)
                const balance=n=>currency(Math.abs(n))+(n===0?'':n>0?' Dr':' Cr')
                const r=reconcileBalance(signed(v.opening,v.side),signed(v.debit),signed(v.credit),signed(v.closing,v.endSide))
                output.textContent='Expected closing   '+balance(r.expected)+'\n'+(r.difference?'Reported minus expected   '+balance(r.difference):'Balances match')
            }else if(tool==='gst-calculator'){
                const result=tax(p,+v.rate,v.mode==='Including GST')
                output.textContent='Taxable amount   '+currency(result.taxable)+'\nGST   '+currency(result.gst)+'\nTotal   '+currency(result.total)
            }else if(tool==='amount-to-words')output.textContent=words(p)
            else if(reminder){
                output.textContent=v.lang==='Hindi'?
                    'नमस्ते '+v.party+' जी, हमारे रिकॉर्ड के अनुसार बिल '+v.ref+' का '+currency(p)+' बकाया है। भुगतान की तारीख '+v.day+' है। अगर भुगतान हो गया है तो कृपया रसीद भेज दें। धन्यवाद, '+v.company:
                    'Hello '+v.party+', our records show '+currency(p)+' outstanding on invoice '+v.ref+', due '+v.day+'. If you have already paid, please share the payment reference. Thank you, '+v.company+'.'
            }else{
                const interest=simpleInterest(p,+v.rate,+v.days)
                output.textContent='Simple interest   '+currency(interest)+'\nPrincipal plus interest   '+currency(p+interest)
            }
            save.hidden=false
        }catch(e){if(version===revision)output.textContent=e.message}
    }
    if(invoice||ledger){find('#add').onclick=add;add()}
    form.oninput=clear
    form.onsubmit=e=>{e.preventDefault();run()}
    form.onreset=()=>{clear();lines.replaceChildren();if(invoice||ledger)add()}
    find('#export button').onclick=async()=>{
        if(documentTool)return window.print()
        if(qr){
            const a=document.createElement('a')
            a.download='upi-qr.png';a.href=code.querySelector('img').src;a.click()
        }else{
            try{await navigator.clipboard.writeText(output.textContent);find('#status').textContent='Copied'}
            catch{find('#status').textContent='Select the result and copy it manually.'}
        }
    }
    if(!qr)run()
}