import {randomInt} from 'node:crypto';
import {supabaseAdmin,hashOtp,normalizePhone} from './whatsappOtp.js';

export async function roleAction(req,res, admin=supabaseAdmin(), send=fetch) {
    const {op,target,grant,search,otp}=req.body;
    const auth=req.headers.authorization||'';
    const fail=(status,error)=>res.status(status).json({error});
    if(!auth.startsWith('Bearer ')) return fail(401,'Sign in again.');
    const {data,error}=await admin.auth.getUser(auth.slice(7));
    const actor=data?.user?.id;
    if(error||!actor) return fail(401,'Sign in again.');
    if(!['list','find','send','confirm'].includes(op)) return fail(400,'Invalid action.');
    const change=op==='send'||op==='confirm';
    if(change && (typeof grant!=='boolean'||typeof target!=='string'||!/^[a-f0-9-]{36}$/.test(target))) return fail(400,'Invalid account.');
    if(op==='confirm' && (typeof otp!=='string'||!/^\d{6}$/.test(otp))) return fail(400,'Enter the six-digit code.');
    const code=op==='send'?String(randomInt(100000,1000000)):otp;
    const {data:result,error:rpcError}=await admin.rpc('platform_role_console',{
        p_actor:actor,p_action:op,p_target:change?target:null,p_grant:change?grant:null,
        p_search:typeof search==='string'?search.trim().slice(0,254):'',
        p_digest:change?hashOtp(`platform-role:${actor}:${target}:${grant}`,code):null
    });
    if(rpcError) return fail(rpcError.code==='42501'?403:503,'Admin access unavailable.');
    if(result.error) return fail(400,result.error);
    if(op!=='send') return res.json(result);
    const phone=normalizePhone(result.phone);
    const response=await send(process.env.WHATSAPP_OTP_API_URL,{
        method:'POST',headers:{'Content-Type':'application/json','x-api-key':process.env.WHATSAPP_OTP_API_KEY},
        body:JSON.stringify({phone,text:`Syncora admin change — ${grant?'Grant':'Remove'} platform admin access for ${result.email}. Code ${code}. Valid for 5 minutes. Never share this code.`})
    });
    if(!response.ok) return fail(503,'Could not deliver code. Try again later.');
    return res.json({last4:phone.slice(-4)});
}
