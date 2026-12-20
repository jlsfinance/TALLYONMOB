// One-off preview integration test. No message delivery, account creation or link writes.
import {createClient} from '@supabase/supabase-js';
import {makeHandler} from '../api/_lib/whatsapp.js';

const handler = makeHandler();
const host = 'preview.test';
async function invoke(body, cookie) {
    const res = {
        code:200,
        setHeader(k,v){ if(k==='Set-Cookie') this.cookie=v.split(';')[0]; },
        status(n){ this.code=n; return this; },
        json(data){ this.data=data; }, end(){}
    };
    await handler({method:body?'POST':'GET',headers:{host,origin:'https://'+host,'content-type':'application/json',cookie},body},res);
    return res;
}
let stage = 'preview configuration';
try {
    if (process.env.VERCEL_ENV !== 'preview') throw new Error();
    const ready = await invoke();
    if (!ready.data?.enabled) {
        console.error(ready.data?.setup || 'Missing configuration');
        throw new Error();
    }
    stage = 'Supabase project';
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL).trim();
    if (new URL(url).origin !== 'https://pfqmqpboomwtxgyfqnsn.supabase.co' ||
        new URL(process.env.VITE_SUPABASE_URL).origin !== new URL(url).origin) throw new Error();
    stage = 'Supabase service-only RPC';
    const db = createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY.trim(),{auth:{persistSession:false,autoRefreshToken:false}});
    // Invalid arguments deliberately trigger the resolver's first guard, before any SQL write.
    const {error} = await db.rpc('syncora_whatsapp_identity',{p_subject:null,p_phone:null,p_user:null});
    if (error?.code !== '22023' || error.message !== 'Invalid verified identity') throw new Error();
    stage = 'AuthAction machine token and transaction';
    const start = await invoke({action:'start'});
    if (!start.cookie || !start.data?.handle || !start.data?.url) {
        if (start.data?.setup) console.error(start.data.setup);
        throw new Error();
    }
    stage = 'AuthAction transaction status';
    const poll = await invoke({action:'status',handle:start.data.handle},start.cookie);
    if (poll.data?.status !== 'pending') throw new Error();
    console.log('WhatsApp preview integration passed. Unsent challenge left to expire.');
} catch {
    console.error('WhatsApp preview check failed at ' + stage);
    process.exitCode=1;
}
