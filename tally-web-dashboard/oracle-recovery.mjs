import {oracleSite} from './api/_lib/oracleSite.js';
const origin=oracleSite();
import {createServer} from 'node:http';
import {recoveryHandler} from './api/_lib/recovery-email.js';
if(process.env.ORACLE_RECOVERY!=='1'||!/^http:\/\/(supabase-)?kong:8000$/.test(process.env.SUPABASE_URL)||!process.env.MAIL_USER||!process.env.MAIL_PASS||!process.env.SUPABASE_SERVICE_ROLE_KEY) throw Error('Recovery configuration incomplete');
const recover=recoveryHandler({defer:p=>void p.catch(()=>console.error('Recovery delivery failed'))});
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.status=n=>{res.statusCode=n;return res};
 res.json=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))};
 if(req.url!=='/api/recovery'||req.method!=='POST'||req.headers.origin!==origin)return res.status(403).end();
 try{
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>4096)return res.status(413).end();chunks.push(chunk)}
  req.body=JSON.parse(Buffer.concat(chunks).toString());
 }catch{return res.status(400).end()}
 try{await recover(req,res)}catch{if(!res.headersSent)res.status(503).end()}
}).listen(8788,'0.0.0.0');
