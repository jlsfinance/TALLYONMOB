import test from 'node:test';
import assert from 'node:assert/strict';
import {jsPDF} from 'jspdf';
import {renderAccountingVoucher} from '../src/lib/accountingVoucher.mjs';
import {INVOICE_STYLES, classifyVoucherDocument} from '../src/lib/invoiceThemes.mjs';

function render(type, themeId, changes={},credit=125000.5) {
    const doc = new jsPDF();
    const summary = renderAccountingVoucher(doc, {
        invoice: {voucher_type:type, voucher_number:'DEMO-012',voucher_date:'2026-12-12',net_amount:125000.5,
            narration:'Sample transaction for local review.', ...changes},
        company:{name:'Demo Traders',address:'Mumbai, Maharashtra'},
        ledgerEntries: [
            {ledger_name:type==='Receipt'?'Bank':type==='Journal'?'Rent expense':type==='Contra'?'Cash':'Sample supplier',is_debit:true,amount:125000.5},
            {ledger_name:type==='Receipt'?'Sample customer':type==='Journal'?'Outstanding expenses':'Bank',is_debit:false,amount:credit}
        ],themeId
    });
    return {doc,summary,content:doc.output()};
}
for(const {id} of INVOICE_STYLES) {
    for(const type of ['Receipt','Payment','Journal','Contra']) test(id+' '+type+' PDF',()=>{
        const {doc,summary,content}=render(type,id);
        assert.equal(doc.getNumberOfPages(),1);
        assert.match(content,/1,25,000\.50/);
        assert.ok(summary.balanced);
        if(type==='Receipt'||type==='Payment'){
            assert.ok(content.includes(type==='Receipt'?'Your amount has been received.':'Your amount has been paid.'));
            assert.match(content,/One Lakh Twenty Five Thousand Rupees and Fifty Paise Only/);
        } else {
            assert.doesNotMatch(content,/Your amount has been|Paid to|Received from/i);
            assert.match(content,/POSTING SUMMARY/);
        }
    });
}
test('Unconfirmed vouchers never confirm settlement',()=>{
    for(const changes of [{is_cancelled:true},{is_optional:'Yes'},{is_deleted:1},{status:'draft'},{status:'pending'},{net_amount:0,total_amount:0, status:'failed'}])
        assert.doesNotMatch(render('Payment','classic',changes).content,/Your amount has been/);
});
test('Journal totals and long notes',()=>{
    const {doc,content}=render('Journal','classic',{narration:'Long note. '.repeat(950)},100);
    assert.ok(doc.getNumberOfPages()>1);
    assert.match(content,/Check totals/);
});
test('Receipt Note and Payment Journal are not settlements',()=>{
    for(const voucher_type of ['Receipt Note','Payment Journal']){
        const kind=classifyVoucherDocument({voucher_type});
        assert.ok(!kind.isReceipt && !kind.isPayment);
    }
});

for (const type of ['Receipt','Payment']) {
    test(type+' PDF keeps multiline voucher notes without the sync marker',()=>{
        const {content} = render(type,'classic',{narration:'First reference\n[Sent from SYNCORA]\nSecond reference'});
        assert.ok(content.includes(type.toUpperCase()+' VOUCHER NOTES'));
        assert.match(content,/First reference[\s\S]*Second reference/);
        assert.doesNotMatch(content,/Sent from SYNCORA/);
        assert.equal(content.split('First reference').length,2);
        assert.doesNotMatch(render(type,'classic',{narration:'  '}).content,/VOUCHER NOTES/);
        assert.match(render(type,'classic',{narration:'',notes:'Customer note'}).content,/Customer note/);
    });
    test(type+' PDF continues long notes and prints confirmation only once',()=>{
        const {content,doc} = render(type,'classic',{narration:'Bill reference\n'.repeat(95)+'Final reference'});
        assert.ok(doc.getNumberOfPages()>1);
        assert.match(content,/CONTINUED/);
        assert.ok(content.indexOf('Final reference')>0 && content.indexOf('Final reference')<content.indexOf('Your amount has been'));
        assert.equal(content.split('Your amount has been').length,2);
    });
}
