import PricingQuestions from '../components/common/PricingQuestions';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Clock, CreditCard, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useLicenseGate } from '@/contexts/LicenseGateContext';
import { formatPlanPrice } from '@/config/subscriptionPlans';
import { useSubscriptionCatalog } from '@/hooks/useSubscriptionCatalog';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/insforge';
import { useAuth } from '@/contexts/AuthContext';
import PublicPricingIntro from '../components/common/PublicPricingIntro';
import SyncoraBrand from '../components/common/SyncoraBrand';
import './SubscriptionPage.css';

export default function SubscriptionPage() {
    const publicPricing = useLocation().pathname === '/pricing';
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { license, isLoading, licenseError, refresh } = useLicenseGate();
    const { user, loading: authLoading } = useAuth() as any;
    const catalog = useSubscriptionCatalog();
    const plans = catalog.data || [];
    const [couponInput, setCouponInput] = useState('');
    const carouselRef = useRef<HTMLElement>(null);
    const [visiblePlan, setVisiblePlan] = useState(0);
    const [appliedCode, setAppliedCode] = useState('');
    const [refreshing, setRefreshing] = useState(false);
    const [refreshError, setRefreshError] = useState('');
    const [checkoutBusy,setCheckoutBusy]=useState(false);
    const [checkoutError,setCheckoutError]=useState('');
    const checkoutRequest=useRef<{key:string;id:string}|null>(null);
    const apiBase=String(import.meta.env.VITE_SUBSCRIPTION_API_URL || '').replace(/\/$/,'');
    const availability=useQuery({ queryKey:['checkout-availability',apiBase], queryFn:async()=>{
        const response=await fetch(apiBase+'/api/v1/subscriptions/availability',{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok) throw new Error('Checkout unavailable');
        return response.json() as Promise<{enabled:boolean;testMode?:boolean}>;
    },retry:1,refetchInterval:30000 });
    const testRestricted = Boolean(availability.data?.testMode && !license.isAdmin);
    const paymentLabel = availability.isLoading ? 'Checking payments…' : availability.isError ? 'Payment connection failed' : testRestricted ? 'Live payments not enabled' : availability.data?.enabled ? (availability.data.testMode ? 'Continue to test payment' : 'Continue to payment') : 'Payment unavailable';
    const subscriptionRequest=async(path:string,body?:unknown)=>{
        const {data:{session}}=await supabase.auth.getSession();
        if(!session) throw new Error('Please sign in to continue.');
        const response=await fetch(apiBase+'/api/v1/subscriptions'+path, {method:body?'POST':'GET',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});
        const data=await response.json();
        if(!response.ok) { if(response.status===409 && checkoutRequest.current) { sessionStorage.removeItem(checkoutRequest.current.key); checkoutRequest.current=null; } throw new Error(data.error || 'Payment verification unavailable. Please retry.'); }
        return data;
    };
    const beginCheckout=async()=>{
        if(!selectedPlan || checkoutBusy) return;
        setCheckoutBusy(true);setCheckoutError('');
        try {
            const key='syncora-attempt:'+JSON.stringify([user?.id,selectedSlug,appliedCode]);
            // Preserve the same order after a timeout or reload until the server returns a checkout.
            if(checkoutRequest.current?.key!==key) {
                checkoutRequest.current={key,id:sessionStorage.getItem(key) || crypto.randomUUID()};
                sessionStorage.setItem(key,checkoutRequest.current.id);
            }
            const result=await subscriptionRequest('/checkout',{planSlug:selectedSlug,couponCode:appliedCode || null,requestId:checkoutRequest.current.id});
            if(result.status==='paid') { sessionStorage.removeItem(key); navigate('/subscription/payment-result?checkout='+encodeURIComponent(result.orderId));return; }
            const url=new URL(result.checkoutUrl);
            const origin = result.provider === 'ampay' ? result.checkoutOrigin : 'https://rzp.io';
            if(url.protocol!=='https:' || url.username || url.password || url.origin!==origin) throw new Error('Invalid payment destination');
            window.localStorage.setItem('syncora-pending-checkout:'+user.id,result.orderId);
            sessionStorage.removeItem(key);
            window.location.assign(result.checkoutUrl);
        } catch(error) { setCheckoutError(error instanceof Error?error.message:'Could not start checkout'); }
        finally { setCheckoutBusy(false); }
    };
    useEffect(()=>{
        if(!user?.id) return;
        const order=searchParams.get('checkout');
        if(!order) return;
        navigate('/subscription/payment-result?checkout='+encodeURIComponent(order), { replace: true });
    },[user?.id,searchParams,navigate]);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const selectedSlug = searchParams.get('plan');
    const selectedPlan = plans.find(plan => plan.id === selectedSlug);
    const quote = useQuery({
        queryKey: ['subscription-quote', selectedSlug, appliedCode, user?.id],
        queryFn: async () => {
            const { data, error } = await supabase.rpc('quote_subscription_plan', {
                p_plan_slug: selectedSlug, p_coupon_code: appliedCode || null,
            });
            if (error) throw error;
            return data as { valid: boolean; error?: string; price: number; discount: number; final_amount: number; coupon_code?: string };
        },
        enabled: !!selectedPlan,
        refetchInterval: 5000,
        staleTime: 0,
    });
    const validQuote = quote.data?.valid && !quote.isFetching && !quote.isError ? quote.data : null;

    useEffect(() => { setCouponInput(''); setAppliedCode(''); }, [selectedSlug, user?.id]);
    const active = Boolean(user?.id) && (license.status === 'active' || license.status === 'trial');

    useEffect(() => {
        const dialog = dialogRef.current;
        if (selectedPlan && !dialog?.open) dialog?.showModal();
        if (!selectedPlan && dialog?.open) dialog.close();
    }, [selectedPlan?.id]);

    const closeDetails = () => {
        if (!searchParams.has('plan')) return;
        const next = new URLSearchParams(searchParams);
        next.delete('plan');
        setSearchParams(next, { replace: true });
    };

    const checkStatus = async () => {
        setRefreshing(true);
        setRefreshError('');
        try { await refresh(); }
        catch { setRefreshError('Could not refresh your subscription. Please try again.'); }
        finally { setRefreshing(false); }
    };

    return (
        <main className={publicPricing ? "subscription-page public-plans" : "subscription-page"}>
            <div className="subscription-wrap">
                <header className="subscription-nav">
                    {publicPricing ? <>
                        <a href="/" aria-label="Syncora home"><SyncoraBrand theme="light" iconSize={32} wordmarkHeight={16}/></a>
                        <nav className="public-nav"><a href="/live-demo">Demo</a><a href="/download">Download</a><a href="/support">Support</a><a href="/login">Sign in</a></nav>
                    </> : <>
                    <button type="button" onClick={() => navigate('/dashboard')} className="subscription-back"><ArrowLeft size={18} /> Back to app</button>
                    <span className="subscription-brand inline-flex items-center gap-2"><SyncoraBrand theme="auto" iconSize={28} wordmarkHeight={14} /><span> / PLANS</span></span>
                    </>}
                </header>

                {publicPricing && !user?.id ? <section className="plan-heading">
                    <h1>Tally mobile app pricing for Syncora</h1><a href="/login">Start a 90-day free trial →</a></section> :
                <section aria-label="My subscription" className={`subscription-status ${active ? 'has-active-plan' : ''}`}>
                    <div className="subscription-status-icon"><ShieldCheck size={22} /></div>
                    <div className="subscription-status-copy">
                        <h1>{publicPricing ? 'Syncora Pricing & 90-Day Free Trial' : 'My subscription'}</h1>
                        <p>{authLoading || isLoading ? 'Checking subscription…' : !user?.id ? 'Sign in to view your plan' : licenseError || (active ? license.planName || (license.status === 'trial' ? 'Trial' : 'Active subscription') : license.status === 'expired' ? 'Your subscription has expired' : license.status === 'blocked' ? 'Account blocked — contact support' : license.status === 'suspended' ? 'Account suspended — contact support' : license.status === 'unknown' ? 'Status unavailable' : license.status === 'revoked' ? 'Subscription revoked' : 'No active plan')}</p>
                        {!authLoading && !isLoading && active && license.expiryDate
                            ? <div className="subscription-status-meta"><span className="subscription-active-pill">{license.status === 'trial' ? 'Trial' : 'Active'}</span><span>Until {new Date(license.expiryDate).toLocaleDateString('en-IN')}</span><span>{Math.max(0, license.daysLeft).toLocaleString('en-IN')} days left</span></div>
                            : <span>{authLoading || isLoading ? 'Loading your current plan…' : !user?.id ? 'Your subscription is linked to your account.' : licenseError ? 'Refresh to check your current access.' : 'Choose a plan below to activate or renew access.'}</span>}
                        {!authLoading && !user?.id && <Link to="/login" className="subscription-sign-in">Sign in →</Link>}
                    </div>
                    <button type="button" onClick={checkStatus} disabled={refreshing || isLoading || !user?.id} aria-label="Refresh subscription" className="subscription-refresh"><RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /></button>
                </section>}
                {refreshError && <p role="alert">{refreshError}</p>}
                {checkoutError && <p role="status" className="subscription-catalog-message">{checkoutError}</p>}
                {user?.id && window.localStorage.getItem('syncora-pending-checkout:'+user.id) && <p className="subscription-catalog-message"><Link to={'/subscription/payment-result?checkout='+encodeURIComponent(window.localStorage.getItem('syncora-pending-checkout:'+user.id)!)}>Check your recent payment →</Link></p>}

                <PublicPricingIntro />
                {catalog.isLoading && <p role="status" className="subscription-catalog-message">Loading current plans…</p>}
                {catalog.isError && <p role="alert" className="subscription-catalog-message">Current prices could not be loaded. <button type="button" onClick={() => void catalog.refetch()}>Try again</button></p>}
                {!catalog.isLoading && !catalog.isError && plans.length === 0 && <p role="status" className="subscription-catalog-message">No plans are available right now. Please check again later.</p>}
                {!catalog.isLoading && selectedSlug && !selectedPlan && <p role="status" className="subscription-catalog-message">The selected plan is no longer available. Please choose another plan.</p>}
                <div className="subscription-section-heading"><div><h2>{active ? 'Renew or upgrade' : 'Choose your plan'}</h2><p>Choose the access period for your account.</p></div><span className="subscription-swipe-hint">Swipe to explore <ArrowRight size={14} /></span></div>
                <section ref={carouselRef} className="subscription-plans" aria-label="Subscription plans" tabIndex={0} onScroll={() => {
                    const container = carouselRef.current;
                    if (!container) return;
                    const children = Array.from(container.children) as HTMLElement[];
                    const index = children.reduce((best, child, i) => Math.abs(child.offsetLeft - children[0].offsetLeft - container.scrollLeft) < Math.abs(children[best].offsetLeft - children[0].offsetLeft - container.scrollLeft) ? i : best, 0);
                    setVisiblePlan(index);
                }}>
                    {plans.map(plan => (
                        <article key={plan.id} data-plan={plan.id} className={`subscription-card ${plan.id === 'half_yearly' ? 'subscription-card-featured' : ''}`}>
                            <div className="subscription-card-top">
                                <span className="subscription-plan-icon">{plan.id === 'yearly' ? <Sparkles size={21} /> : <Clock size={21} />}</span>
                                {plan.badge && <span className="subscription-badge">{plan.badge}</span>}
                            </div>
                            <h2>{plan.title}</h2>
                            {active && license.planSlug === plan.id && <span className="subscription-current-plan">✓ Your current plan</span>}
                            <p className="subscription-description">{plan.durationDays} days of access</p>
                            <div className="subscription-price">{formatPlanPrice(plan.price)}<span> / {plan.period}</span></div>
                            <p className="subscription-billing"><ShieldCheck size={12} /> Billed once · 18% GST extra</p>
                            <div className="subscription-divider" />
                            <ul>
                                <li><Check size={16} /> Tally on Android and web</li>
                                <li><Check size={16} /> Windows connector</li>
                                <li><Check size={16} /> Party ledgers and stock reports</li>
                            </ul>
                            <button type="button" className="subscription-buy" onClick={() => {
                                const next = new URLSearchParams(searchParams);
                                next.set('plan', plan.id);
                                setSearchParams(next);
                            }} aria-label={`Buy ${plan.title} plan for ${formatPlanPrice(plan.price)}`}>
                                Buy Now <ArrowRight size={17} />
                            </button>
                        </article>
                    ))}
                </section>

                {plans.length > 1 && <nav className="subscription-carousel-controls" aria-label="Choose a plan card">
                    <button type="button" aria-label="Previous plan" disabled={visiblePlan === 0} onClick={() => carouselRef.current?.children[visiblePlan - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })}><ChevronLeft size={18} /></button>
                    <div>{plans.map((plan, index) => <button key={plan.id} type="button" className={visiblePlan === index ? 'is-current' : ''} aria-label={`Show ${plan.title}`} aria-current={visiblePlan === index ? 'true' : undefined} onClick={() => carouselRef.current?.children[index]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })} />)}</div>
                    <button type="button" aria-label="Next plan" disabled={visiblePlan === plans.length - 1} onClick={() => carouselRef.current?.children[visiblePlan + 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })}><ChevronRight size={18} /></button>
                </nav>}
                <aside className="subscription-note"><CreditCard size={18} /><p><strong>{availability.data?.enabled ? 'Secure online payment.' : 'Online payments are being configured.'}</strong> Your subscription activates only after payment is verified.</p></aside>
                {publicPricing && <PricingQuestions />}
                <footer className="subscription-footer"><span>Need a hand choosing?</span><Link to="/support">Get in touch <ArrowRight size={14} /></Link></footer>
            </div>

            <dialog ref={dialogRef} className="subscription-dialog" onClose={closeDetails} onClick={event => { if (event.target === event.currentTarget) dialogRef.current?.close(); }} aria-labelledby="plan-details-title">
                {selectedPlan && <div className="subscription-dialog-content">
                    <button type="button" autoFocus className="subscription-dialog-close" onClick={() => dialogRef.current?.close()} aria-label="Close plan details"><X size={20} /></button>
                    <span className="subscription-eyebrow">YOUR SELECTED PLAN</span>
                    <h2 id="plan-details-title">{selectedPlan.title}</h2>
                    <p className="subscription-dialog-intro">Subscription for {selectedPlan.period}</p>
                    <form className="subscription-coupon" onSubmit={event => {
                        event.preventDefault();
                        const code = couponInput.trim().toUpperCase();
                        if (!code) return;
                        if (appliedCode === code) void quote.refetch();
                        else setAppliedCode(code);
                    }}>
                        <label htmlFor="subscription-coupon-code">Have a coupon?</label>
                        <div><input id="subscription-coupon-code" maxLength={80} value={couponInput} placeholder="Enter coupon code" autoComplete="off" onChange={event => { setCouponInput(event.target.value.toUpperCase()); setAppliedCode(''); }} />
                        <button type="submit" disabled={!couponInput.trim() || quote.isFetching}>Apply</button></div>
                    </form>
                    {appliedCode && quote.isFetching && <p role="status" className="subscription-coupon-message">Checking coupon…</p>}
                    {quote.isError && <p role="alert" className="subscription-coupon-message">Could not verify the price or coupon. Please try again.</p>}
                    {!quote.isFetching && quote.data && !quote.data.valid && <p role="alert" className="subscription-coupon-message">{quote.data.error}</p>}
                    {validQuote?.coupon_code && <p role="status" className="subscription-coupon-message">{validQuote.coupon_code} applied. <button type="button" onClick={() => { setCouponInput(''); setAppliedCode(''); }}>Remove</button></p>}
                    <div className="subscription-summary"><span>Plan price</span><strong>{formatPlanPrice(validQuote?.price ?? selectedPlan.price)}</strong></div>
                    {validQuote && validQuote.discount > 0 && <div className="subscription-total"><span>Coupon discount</span><span>−{formatPlanPrice(validQuote.discount)}</span></div>}
                    <div className="subscription-total"><strong>After discount</strong><strong>{formatPlanPrice(validQuote?.final_amount ?? selectedPlan.price)}</strong></div>
                    <p className="subscription-coupon-message">The final payable amount is verified by the server when checkout starts.</p>
                    {availability.isLoading && <p role="status">Checking payment availability…</p>}
                    {availability.isError && <p role="alert">Could not connect to payments. <button type="button" onClick={()=>void availability.refetch()} className="underline">Retry</button></p>}
                    {!availability.isLoading && !availability.isError && !availability.data?.enabled && <p role="status" className="subscription-unavailable">Online payments are not configured yet. Contact support to activate a plan.</p>}
                    {availability.data?.testMode && <p role="status">{testRestricted ? 'Payments are currently being tested. Contact support for activation.' : 'Test mode: no real money will be charged.'}</p>}
                    {checkoutError && <p role="alert">{checkoutError}</p>}
                    <button type="button" onClick={()=>void beginCheckout()} disabled={!availability.data?.enabled || testRestricted || !validQuote || checkoutBusy || !user?.id} className="subscription-buy"><CreditCard size={17} /> {checkoutBusy ? 'Preparing checkout…' : paymentLabel}</button>
                    <button type="button" className="subscription-change" onClick={() => dialogRef.current?.close()}>Compare other plans</button>
                </div>}
            </dialog>
        </main>
    );
}
