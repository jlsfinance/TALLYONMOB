import handler from '../api/_lib/whatsapp.js';
if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/syncora-guide-preview-ed6cfe1') {
    const host = 'preview.invalid';
    const req = {method:'POST',headers:{host,origin:'https://'+host,'content-type':'application/json','x-forwarded-for':'192.0.2.1'},body:{action:'start'}};
    const res = {setHeader(){},status(){return this},end(){},json(body){
        console.log('WA check:',body.handle?'transaction ready':body.setup || 'start failed');
    }};
    try { await handler(req,res); } catch { console.log('WA check: handler failed'); }
}
