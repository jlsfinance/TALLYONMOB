import {sellerAddress} from './invoiceEntry.mjs';
import {validUpi} from './invoiceUpi.mjs';

const clean = value => String(value ?? '').trim();
export const paymentKey = (user,company) => ['company-payment',user,company];

export function companyProfile(company,row) {
    const source = row ?? company;
    return {
        business_name: clean(source?.business_name) || clean(company?.name),
        upi_id: clean(source?.upi_id),
        bank_name: clean(source?.bank_name),
        account_number: clean(source?.account_number ?? source?.bank_account ?? source?.bank_account_no),
        ifsc_code: clean(source?.ifsc_code ?? source?.bank_ifsc).toUpperCase(),
        bank_branch: clean(source?.bank_branch),
        qr_enabled: source?.qr_enabled !== false
    };
}

export function usableUpi(value) {
    return validUpi(value) && !['business@upi','business@paytm'].includes(clean(value).toLowerCase());
}

export function paymentUri(profile,amount,note) {
    if (!usableUpi(profile?.upi_id)) return '';
    const params = new URLSearchParams({pa:profile.upi_id,pn:profile.business_name,cu:'INR'});
    if (amount !== '' && amount != null) {
        if (!Number.isFinite(Number(amount)) || Number(amount)<.01) return '';
        params.set('am',Number(amount).toFixed(2));
    }
    if (note) params.set('tn',note);
    return 'upi://pay?' + params.toString().replaceAll('+','%20');
}

export function paymentCompany(company,profile) {
    const p=profile || companyProfile(null,null);
    return {...company,...p,address:sellerAddress(company?.state,company?.address),upi_id:usableUpi(p.upi_id) ? p.upi_id : '',
        bank_account:p.account_number,bank_account_no:p.account_number,bank_ifsc:p.ifsc_code,
        bank_details:'',payment_profile:true};
}

export async function readPaymentProfile(db,companyId) {
    if (!companyId) throw new Error('Select a company first.');
    const {data,error}=await db.from('company_payment_settings').select('*').eq('company_id',companyId).maybeSingle();
    if (error) throw error;
    if (data && data.company_id !== companyId) throw new Error('Unexpected payment company.');
    return data ?? null;
}

export async function savePaymentProfile(db,company,draft,canManage,previous) {
    if (!company?.id || !canManage) throw new Error('Billing Manage permission required.');
    const profile=companyProfile(company,draft);
    if (profile.upi_id && !usableUpi(profile.upi_id)) throw new Error('Enter your business UPI ID or leave it blank.');
    if (profile.ifsc_code && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(profile.ifsc_code)) throw new Error('Check your 11-character IFSC.');
    if (profile.account_number && !/^[a-z0-9-]{4,40}$/i.test(profile.account_number)) throw new Error('Check the bank account number.');
    const table=db.from('company_payment_settings');
    const changes={...profile,updated_at:new Date().toISOString()};
    let query;
    if (!previous) query=table.insert({...changes,company_id:company.id});
    else {
        if (company.id!==previous.company_id) throw new Error('Company changed. Reopen settings.');
        query=table.update(changes).eq('company_id',company.id);
        query=previous.updated_at ? query.eq('updated_at',previous.updated_at) : query.is('updated_at',null);
    }
    const {data,error}=await query.select('*').maybeSingle();
    if (['42703','PGRST204'].includes(error?.code)) throw new Error('The cloud database needs the payment settings migration before saving.');
    if (error?.code==='23505'||(!error&&!data)) throw new Error('Settings changed. Reload and review before saving.');
    if (error) throw error;
    if (data.company_id!==company.id || Object.keys(profile).some(k=>data[k]!==profile[k])) throw new Error('Could not verify the saved payment settings.');
    return data;
}

export function matchesPayee(link,profile) {
    if (!usableUpi(profile?.upi_id) || !link?.link_url?.startsWith('upi://pay?')) return false;
    const q=new URL(link.link_url).searchParams;
    return q.getAll('pa').length===1 && q.get('pa')===profile.upi_id &&
        q.getAll('am').length===1 && Number(q.get('am'))>0 && Number(q.get('am'))===Number(link.amount);
}
