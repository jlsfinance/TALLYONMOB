import {Users} from 'lucide-react';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '../contexts/AuthContext';
import {supabase} from '../lib/insforge';
import {inquiryUrl} from '../config/publicSales.mjs';
import PublicPageLayout from '../components/common/PublicPageLayout';

export default function PartnerPortal(){
    const {user,loading}=useAuth() as any;
    const [creating,setCreating]=useState(false);
    const [notice,setNotice]=useState('');
    const load=async(create:boolean)=>{
        const {data,error}=await supabase.rpc('syncora_referral_summary',{create_invite:create});
        if(error || !data) throw new Error('Referrals unavailable');
        return data as {code:string|null,signups:number};
    };
    const summary=useQuery({queryKey:['my-referrals',user?.id],enabled:!!user?.id,queryFn:()=>load(false),retry:0});
    const invite=summary.data?.code ? location.origin+'/login?mode=signup&ref='+summary.data.code : '';
    async function generate(){
        setCreating(true);setNotice('');
        try {await load(true);await summary.refetch()}
        catch {setNotice('We could not create the link. Please try again.')}
        finally {setCreating(false)}
    }
    return <PublicPageLayout icon={Users} title="Referral portal" canonicalPath="/partners" badge="Syncora partners"
        description="Invite a client or colleague to try Syncora. Your link does not give them access to your company.">
        <section className="pf-card"><h2>Your invitations</h2>
            <p>New accounts created and verified by email through your link count here. Only the total is shown. No automatic payouts or discounts apply.</p>
            {loading ? <p>Checking sign-in…</p> : !user ? <a href="/login?next=partners" className="pf-cta">Sign in to get your link</a>
                : summary.isLoading ? <p>Loading invitations…</p>
                : summary.isError ? <p role="alert">Referrals are unavailable. <button onClick={()=>summary.refetch()}>Try again</button></p>
                : <>
                    <h3>Verified signups · {summary.data?.signups ?? 0}</h3>
                    {invite ? <><input aria-label="Your referral link" readOnly value={invite} onFocus={e=>e.target.select()} style={{width:'100%',padding:12}}/>
                        <button className="pf-cta" onClick={async()=>{try{await navigator.clipboard.writeText(invite);setNotice('Link copied.')}catch{setNotice('Select the link above to copy it manually.')}}}>Copy link</button></>
                        : <button className="pf-cta" disabled={creating} onClick={generate}>Create referral link</button>}
                    <p role="status">{notice}</p>
                </>}
        </section>
        <section className="pf-card"><h2>For CAs and distributors</h2>
            <p>Walk a client through the sample books before they connect Tally. Keep client data in their own account.</p>
            <a href="/live-demo" className="pf-cta">Open training company</a>{' '}
            <a href={inquiryUrl('could we discuss client onboarding and partner terms?')} className="pf-cta">Discuss onboarding</a>
        </section>
    </PublicPageLayout>
}
