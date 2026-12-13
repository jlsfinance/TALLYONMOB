import {useMemo} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {supabase} from '@/lib/supabase';
import {companyProfile,paymentCompany,paymentKey,readPaymentProfile,savePaymentProfile} from '@/lib/companyPayments.mjs';

export function useCompanyPayments() {
    const {user,selectedCompany:company,can,permissionsLoading}=useAuth() as any;
    const canManage=!!can?.('Billing:Manage');
    const canRead=canManage || !!can?.('Billing:View');
    const key=paymentKey(user?.id,company?.id);
    const client=useQueryClient();
    const enabled=!!(company?.id && user?.id && canRead && !permissionsLoading);
    const query=useQuery(key,()=>readPaymentProfile(supabase,company.id),{
        enabled, staleTime:30000, refetchOnWindowFocus:true,refetchOnReconnect:true,refetchInterval:60000,retry:1
    });
    const ready=enabled && query.isSuccess;
    const profile=useMemo(()=>ready ? companyProfile(company,query.data) : companyProfile(null,null),[ready,company,query.data]);
    const details=useMemo(()=>paymentCompany(company,profile),[company,profile]);
    async function save(draft:typeof profile,previous:any) {
        if (!ready) throw new Error('Payment settings unavailable.');
        const saved=await savePaymentProfile(supabase,company,draft,canManage,previous);
        await client.cancelQueries({queryKey:key,exact:true});
        client.setQueryData(key,saved);
    }
    return {profile,details,ready,save,canManage,canRead,company,user,previous:query.data,
        loading:permissionsLoading || (enabled && query.isLoading),error:query.isError,retry:query.refetch};
}
