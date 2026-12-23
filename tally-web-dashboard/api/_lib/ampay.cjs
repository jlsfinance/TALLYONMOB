const crypto = require('node:crypto');
const endpoint = 'https://dashboard.ampay.in/api/v1/payment/create';
const events = new Map(['paid','failed','cancelled','expired'].map(status =>
    ['payment.' + (status === 'paid' ? 'succeeded' : status), status]));
function check(ok, message = 'Payment verification unavailable', status = 503) {
    if (!ok) throw Object.assign(new Error(message), {status});
}
function safeUrl(value, origin) {
    const url = new URL(value);
    check(url.protocol === 'https:' && !url.username && !url.password && url.origin === origin);
    return url;
}
function config(env, mode) {
    check(['test','live'].includes(mode));
    const prefix = 'AMPAY_' + mode.toUpperCase() + '_';
    const key = env[prefix+'API_KEY'], secret = env[prefix+'WEBHOOK_SECRET'];
    const origin = env[prefix+'CHECKOUT_ORIGIN'], redirect = env[prefix+'REDIRECT_URL'];
    check(key?.trim() && secret?.startsWith('whsec_') && secret.length > 6 && origin);
    check(!/placeholder|your_|change.?me/i.test(key + secret));
    check(key !== env['AMPAY_'+(mode==='test'?'LIVE':'TEST')+'_API_KEY']);
    check(secret !== env['AMPAY_'+(mode==='test'?'LIVE':'TEST')+'_WEBHOOK_SECRET']);
    safeUrl(origin,origin);
    if (redirect) safeUrl(redirect,env[prefix+'REDIRECT_ORIGIN']);
    return {key,secret,origin,redirect};
}
function verify(raw, signature, secret, now = Date.now()) {
    const match = typeof signature === 'string' && /^t=(\d{1,12}),\s*v1=([a-f0-9]{64})$/i.exec(signature);
    const invalid = 'Invalid Am Pay signature';
    check(Buffer.isBuffer(raw) && match && Math.abs(Math.floor(now/1000)-Number(match[1])) <= 300,invalid,401);
    const expected = crypto.createHmac('sha256',secret).update(match[1]+'.').update(raw).digest();
    check(crypto.timingSafeEqual(expected,Buffer.from(match[2],'hex')),invalid,401);
    try { return JSON.parse(raw.toString('utf8')); }
    catch { check(false,'Invalid webhook JSON',400); }
}
function transaction(tx,mode) {
    check(tx?.mode === mode && typeof tx.id === 'string' && tx.id.trim() && tx.id.length <= 256 &&
        typeof tx.reference === 'string' && /^[a-f0-9-]{36}$/i.test(tx.reference) &&
        tx.currency === 'INR' && Number.isSafeInteger(tx.amountPaise) && tx.amountPaise > 0,
        'Payment details do not match',409);
}
function result(order) {
    const status = order.ampay_status || 'pending';
    return {orderId:order.id, status, provider:'ampay', testMode:order.payment_provider === 'ampay_test'};
}
async function create(service,order,mode) {
    const {key,origin,redirect} = config(service.env,mode);
    const amountPaise = Number(order.amount_paise);
    check(Number.isSafeInteger(amountPaise) && amountPaise > 0);
    const payload = {amountPaise,reference:order.id,description:'Syncora subscription - '+order.plan_slug};
    if (redirect) {
        const url = new URL(redirect);
        url.searchParams.set('checkout',order.id);
        payload.redirectUrl = url.toString();
    }
    const checkout = value => {
        safeUrl(value,origin);
        return {...result(order),checkoutUrl:value,checkoutOrigin:origin};
    };
    if (order.ampay_status === 'paid') return result(order);
    check(order.ampay_status === 'pending','Start a new checkout',409);
    if (order.checkout_url) return checkout(order.checkout_url);
    const response = await service.fetch(endpoint,{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':order.id},
        body:JSON.stringify(payload)
    });
    check(response.ok,'Unable to create checkout. Retry the same request.');
    const {success,data:tx} = await response.json();
    check(success === true);
    transaction(tx,mode);
    check(tx.amountPaise === amountPaise && tx.reference === order.id && tx.source === 'api',
        'Gateway checkout did not match the order',409);
    const destination = checkout(tx.paymentUrl);
    const {data,error} = await service.db.from('subscription_orders')
        .update({gateway_link_id:tx.id,checkout_url:tx.paymentUrl})
        .eq('id',order.id).eq('user_id',order.user_id).eq('payment_provider','ampay_'+mode)
        .is('gateway_link_id',null).select('id').maybeSingle();
    check(!error);
    if (!data) {
        const saved = await service.order(order.id,order.user_id);
        check(saved.gateway_link_id === tx.id && saved.checkout_url === tx.paymentUrl);
        return saved.ampay_status === 'pending' ? destination : result(saved);
    }
    return destination;
}
async function webhook(service,raw,headers,mode) {
    check(['test','live'].includes(mode));
    const secret = service.env['AMPAY_'+mode.toUpperCase()+'_WEBHOOK_SECRET'];
    check(secret?.startsWith('whsec_') && secret.length > 6 && !/placeholder|your_|change.?me/i.test(secret)
        && secret !== service.env['AMPAY_'+(mode==='test'?'LIVE':'TEST')+'_WEBHOOK_SECRET']);
    const body = verify(raw,headers['x-mixpay-signature'],secret);
    const delivery = headers['x-mixpay-delivery'];
    check(typeof delivery === 'string' && delivery.trim() && delivery.length <= 256 &&
        body?.mode === mode && typeof body.event === 'string' && headers['x-mixpay-event'] === body.event,
        'Invalid webhook metadata',400);
    if (!events.has(body.event)) return {ignored:true};
    const tx = body.data?.transaction;
    transaction(tx,mode);
    check(tx.status === events.get(body.event) && !(mode === 'test' && tx.lateSuccess === true),
        'Inconsistent transaction status',409);
    // Acknowledge only after a durable commit. No gateway round trip or outbound messages.
    const {data,error} = await service.db.rpc('apply_ampay_event',{
        p_mode:mode,p_delivery:delivery,p_order:tx.reference,p_transaction:tx.id,
        p_amount:tx.amountPaise,p_currency:tx.currency,p_status:tx.status,p_late:tx.lateSuccess === true
    }).abortSignal(AbortSignal.timeout(5500));
    check(!error && data?.success);
    return {received:true};
}
module.exports = {config,create,result,webhook,verify};
