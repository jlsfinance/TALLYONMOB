// Public training data only. No authentication or connection to a customer company.
const titles = ['Dashboard','Party ledger','Sales','Purchases','E-Invoice','E-Way Bill','Export','Import','Stock','Profit & Loss','Balance Sheet','All vouchers']
const keys = ['dashboard','ledger','sales','purchases','einvoice','eway','export','import','stock','profit','balance','all']
const types = ['Sales','Purchase','Receipt','Payment','Credit Note','Debit Note','Journal','Contra']
const params = new URLSearchParams(location.search)
const root = document.querySelector('#workspace')
const embedded = window.self !== window.top
if (embedded) document.body.classList.add('embed')
const money = p => '₹' + (p / 100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const date = d => String(d).replace(/(....)(..)(..)/,'$3/$2/$1')
const ref = i => 'DM-' + String(i+1).padStart(4,'0')
const party = i => i ? (i<=120 || i===201 || i===202 ? 'Customer ' : 'Supplier ') + String(i).padStart(3,'0') : 'Internal'
const item = n => 'Product ' + String(n).padStart(2,'0')
const row = (a,b) => '<div class="row"><span>'+a+'</span><b>'+b+'</b></div>'
const btn = (label, attr) => '<button type="button" '+attr+'>'+label+'</button>'
const table = (header,body) => '<div class="table"><table><thead><tr>'+header.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body.map(cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const stats = list => '<div class="stats">'+list.map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div>'
const fy = d => Math.floor((d-400)/10000)
function start({rows, stock, totals}) {
    // Each tuple holds date, type, anonymised party, paise, document flags and item rows.
    const all = rows.map(([day,type,id,amount,flags,items],i)=>({day,type,id,amount,flags,items,i}))
    const people = [...new Set(all.map(r=>r.id).filter(Boolean))].sort((a,b)=>a-b)
    const years = [...new Set(all.map(r=>fy(r.day)))].sort()
    let tab = Math.max(0,keys.indexOf(params.get('view'))), selected=people[0], page=0, year=0
    const size=8
    root.innerHTML = '<div class="bar"><strong>Shaurya Traders · Demo</strong><small>Read-only sample</small></div><div class="tabs">'+titles.map((s,i)=>btn(s,'data-tab="'+i+'"')).join('')+'</div>'+
        '<div class="fields"><label>Financial year<select id="year"><option value="0">All years</option>'+years.map(y=>'<option value="'+y+'">'+y+'–'+(y+1)+'</option>').join('')+'</select></label>'+
        '<label>Party<select id="party">'+people.map(p=>'<option value="'+p+'">'+party(p)+'</option>').join('')+'</select></label></div><div id="paper"></div><div class="actions"></div>'
    const paper = root.querySelector('#paper'), actions=root.querySelector('.actions')
    const yearsBox=root.querySelector('#year'), parties=root.querySelector('#party')
    const sign = r => [0,3,5].includes(r.type) ? r.amount : -r.amount
    const sum = (list,fn) => list.reduce((a,r)=>a+fn(r),0)
    const balance = n => money(Math.abs(n))+(n<0?' Cr':n>0?' Dr':'')
    function render(){
        root.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.tab)===tab)))
        const fixed=[8,9,10].includes(tab)
        parties.parentElement.hidden=tab!==1
        yearsBox.parentElement.hidden=fixed
        actions.innerHTML=''
        let list=all.filter(r=>!year||fy(r.day)===year)
        let html='<h2>'+titles[tab]+'</h2>'
        if(tab===0){
            const sales=list.filter(r=>r.type===0), purchases=list.filter(r=>r.type===1)
            html+=stats([['Vouchers',list.length.toLocaleString('en-IN')],['Active parties',new Set(list.map(r=>r.id).filter(Boolean)).size],['Sales incl. tax',money(sum(sales,r=>r.amount))],['Purchases incl. tax',money(sum(purchases,r=>r.amount))]])
            html+='<p>Select a voucher number to open the document and save a sample PDF.</p>'
        }else if(tab===1){
            list=list.filter(r=>r.id===selected)
            const opening=year?sum(all.filter(r=>r.id===selected && fy(r.day)<year),sign):0
            html+='<p>'+party(selected)+' · Starting from zero at the beginning of the sample.</p>'+stats([['Opening',balance(opening)],['Closing',balance(opening+sum(list,sign))]])
        }else if(tab===2||tab===3)list=list.filter(r=>r.type===tab-2)
        else if(tab>=4&&tab<=7)list=list.filter(r=>r.flags & (1<<(tab-4)))
        else if(tab===8){
            paper.innerHTML=html+'<p>Closing snapshot · quantities in each item’s native unit</p>'+table(['Stock item','Quantity','Book value'],stock.map(([q,v],i)=>[item(i+1),q,money(Math.round(v*100))]))
            return
        }else if(tab===9||tab===10){
            const income=-totals['Sales Accounts'],purchases=totals['Purchase Accounts'],expense=totals['Indirect Expenses'],net=income-purchases-expense
            html+='<p>Illustrative entries across all four years, with zero opening balances. Purchases are expensed. The separate stock snapshot is excluded.</p>'
            if(tab===9)html+=row('Sales excluding tax',money(income))+row('Less purchases',money(purchases))+row('Less indirect expenses',money(expense))+row('Net result',money(net))
            else {
                const assets=['Bank Accounts','Cash-in-Hand','Sundry Debtors'], debts=['Sundry Creditors','Current Liabilities','Duties & Taxes']
                html+='<div class="cols"><div><h3>Liabilities & equity</h3>'+debts.map(k=>row(k,money(-totals[k]))).join('')+row('Retained result',money(net))+row('Total',money(net-sum(debts,k=>totals[k])))+'</div><div><h3>Assets</h3>'+assets.map(k=>row(k,money(totals[k]))).join('')+row('Total',money(sum(assets,k=>totals[k])))+'</div></div>'
            }
            paper.innerHTML=html
            return
        }
        list.sort((a,b)=>b.day-a.day||b.i-a.i)
        const start=page*size
        html+=list.length?table(['Date','Voucher','Type',tab===1?'Dr / Cr':'Party','Amount'],list.slice(start,start+size).map(r=>[date(r.day),btn(ref(r.i),'data-id="'+r.i+'"'),types[r.type],tab===1?(sign(r)>0?'Dr':'Cr'):party(r.id),money(r.amount)])):'<p>No matching entries for this year.</p>'
        paper.innerHTML=html
        if(list.length)actions.innerHTML=btn('Previous','data-step="-1" '+(!page?'disabled':''))+'<small>'+(start+1)+'–'+Math.min(start+size,list.length)+' of '+list.length+'</small>'+btn('Next','data-step="1" '+(start+size>=list.length?'disabled':''))
    }
    function documentView(r){
        const base=sum(r.items,l=>l[2])
        paper.innerHTML='<small>Shaurya Traders · DEMO ONLY · No commercial value</small><h2>'+types[r.type]+' '+ref(r.i)+'</h2>'+row(party(r.id),date(r.day))+
            (r.items.length?table(['Item','Qty','Net amount'],r.items.map(([id,q,p])=>[item(id),q,money(p)]))+row('Tax and adjustments',money(r.amount-base)):'')+
            row('Total',money(r.amount))+
            ['E-Invoice · sample IRN','E-Way Bill · sample reference','Export shipment','Import shipment'].map((name,i)=>r.flags&(1<<i)?row(name,'SAMPLE-'+(i+1)+'-'+ref(r.i)):'').join('')+
            '<small>Identifiers are illustrative and cannot be used for filing or transport.</small>'
        actions.innerHTML=btn('Back to list','data-back')+btn('Print / Save PDF','data-print class="primary"')
    }
    yearsBox.onchange=()=>{year=Number(yearsBox.value);page=0;render()}
    parties.onchange=()=>{selected=Number(parties.value);page=0;render()}
    root.onclick=e=>{
        const b=e.target.closest('button')
        if(!b)return
        if(b.hasAttribute('data-print'))return window.print()
        if(b.dataset.id!==undefined)documentView(all[Number(b.dataset.id)])
        else{
            if(b.dataset.tab!==undefined){tab=Number(b.dataset.tab);page=0}
            if(b.dataset.step)page+=Number(b.dataset.step)
            render()
        }
        if(paper.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'})
    }
    render()
}
fetch('/learn/company.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(start).catch(()=>{root.textContent='Sample company unavailable. Refresh the page to retry.'})
