import {makeHandler} from '../api/_lib/whatsapp.js';
if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/syncora-guide-preview-ed6cfe1') {
    const handler = makeHandler({request:async (url, opts) => {
        const response = await fetch(url, opts);
        if (!response.ok) {
            const data = await response.clone().json().catch(()=>null);
            const reason = JSON.stringify(data);
            const labels = ['unauthorized_client','invalid_client','access_denied','invalid_grant','invalid_scope','invalid_request','invalid audience','not authorized','not allowed','credentials','client secret','client id','grant type','machine','permission','audience','disabled','blocked','not found','subscription','plan','management','origin','whitelist','tenant','forbidden'];
            console.log('WA reason:',data ? labels.filter(label=>reason.toLowerCase().includes(label)).join(',') || 'other JSON' : 'non-JSON',response.headers.has('cf-ray')?'edge':'');
        }
        return response;
    }});
    const host = 'preview.invalid';
    const req = {method:'POST',headers:{host,origin:'https://'+host,'content-type':'application/json','x-forwarded-for':'192.0.2.1'},body:{action:'start'}};
    const res = {setHeader(){},status(){return this},end(){},json(body){
        console.log('WA check:',body.handle?'transaction ready':body.setup || 'start failed');
    }};
    try { await handler(req,res); } catch { console.log('WA check: handler failed'); }
}
