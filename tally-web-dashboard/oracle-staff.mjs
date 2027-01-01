import {createServer} from 'node:http';
const env=process.env;
import {oracleSite,allowStaffPhone} from './api/_lib/oracleSite.js';
const origin=oracleSite();
const test=origin==='https://test.tallyonmob.com';
const api=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
if(!/^http:\/\/(supabase-)?kong:8000$/.test(api)||!key||(test&&!env.STAFF_TEST_PHONE)||!env.WHATSAPP_OTP_API_KEY||new URL(env.WHATSAPP_OTP_API_URL).protocol!=='https:')throw Error('Oracle staff configuration required');
async function rpc(args){
 const r=await fetch(api+'/rest/v1/rpc/oracle_staff',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('rpc');
 return r.json();
}
async function send(phone,id){
 const r=await fetch(env.WHATSAPP_OTP_API_URL,{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-api-key':env.WHATSAPP_OTP_API_KEY},body:JSON.stringify({phone,text:(test?'Syncora Oracle Test':'Syncora')+' • Staff invitation\nSign in with this WhatsApp number at '+origin+'/staff-invite#invite='+id+' to review your invitation within 48 hours. Check the company and role before accepting. Never share your OTP.'}),signal:AbortSignal.timeout(15000)});
 const json=await r.json().catch(()=>null);
 return r.ok && json?.success!==false && json?.ok!==false && !json?.error;
}
createServer(async(req,res)=>{
 const reply=(code,message)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({message}))};
 if(req.method!=='POST'||req.url!=='/api/staff-whatsapp'||req.headers.origin!==origin)return reply(403,'Sign in required');
 try{
 let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)return reply(413,'Too large')}
 const {phone,company,role,name,preview}=JSON.parse(body);
 if(typeof preview==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(preview)){
  const info=await rpc({p_action:'preview',p_id:preview});
  if(!info?.company)return reply(404,'Invitation unavailable');
  return reply(200,info);
 }
 if(!req.headers.authorization?.startsWith('Bearer '))return reply(403,'Sign in required');
 if(!allowStaffPhone(phone))return reply(403,'Invitation delivery unavailable for this number');
 const who=await fetch(api+'/auth/v1/user',{headers:{apikey:key,authorization:req.headers.authorization},signal:AbortSignal.timeout(5000)});
 if(!who.ok)return reply(401,'Sign in again');
 const user=await who.json();
 if(!user.id||user.is_anonymous)return reply(403,'Sign in required');
 const {id}=await rpc({p_action:'send',p_company:company,p_phone:phone,p_role:role,p_name:name,p_id:user.id});
 const sent=await send(phone,id).catch(()=>false);
 await rpc({p_action:sent?'sent':'failed',p_id:id});
 return reply(sent?200:502,sent?'WhatsApp invitation sent':'Delivery not confirmed');
 }catch{return reply(400,'Check permissions, role and company. Wait a minute before retrying.')}
}).listen(8789,'0.0.0.0');
