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
    console.log("All required settings are present in preview.");
} catch {
    console.error('Preview configuration incomplete.');
    process.exitCode=1;
}
