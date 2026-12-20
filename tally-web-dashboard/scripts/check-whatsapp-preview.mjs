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
    stage = 'AuthAction machine token';
    const hostName = process.env.AUTHACTION_DOMAIN.trim().replace(/^https:\/\//i,'').replace(/\/+$/,'').toLowerCase();
    const audience = 'https://' + hostName;
    const response = await fetch(audience+'/oauth2/m2m/token', {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({audience,client_id:process.env.AUTHACTION_CLIENT_ID.trim(),
          client_secret:process.env.AUTHACTION_CLIENT_SECRET.trim(),grant_type:'client_credentials'})
    });
    if (!response.ok || !(await response.json()).access_token) throw new Error();
    console.log('Supabase and machine token checks passed');
} catch {
    console.error('Check failed at ' + stage);
    process.exitCode=1;
}
