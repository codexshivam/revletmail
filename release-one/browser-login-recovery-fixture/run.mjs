import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {randomBytes,createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const npm=resolve(process.env.REVLET_NODE_MODULES||'../revlet-r1-remote/revlet/node_modules');
const esbuild=require(npm+'/esbuild');
const {NextRequest}=require(npm+'/next/server');
const {chromium}=require(resolve(process.env.PW_MODULE||'../r4-web-browser-tools/manual/package'));
const source=resolve(process.env.REVLET_SOURCE_ROOT||'.');
const secret=randomBytes(32).toString('hex');
process.env.TOKEN_ENCRYPTION_SECRET=randomBytes(32).toString('hex');
process.env.REVLET_MAIL_INTERNAL_SECRET=secret;
const user={id:'fixture-member',primaryEmail:'member@alpha.test',role:'MEMBER',sessionsRevokedAt:0};
const org={id:'fixture-tenant',enforceMfa:true,name:'Fixture tenant',domain:'alpha.test'};
const password='fixture-only '+randomBytes(16).toString('hex');
const backup=randomBytes(5).toString('hex').toUpperCase();
const supplemental=randomBytes(5).toString('hex').toUpperCase();
const backupHash=value=>'v2:'+createHmac('sha256',secret).update(user.id+':'+value).digest('hex');
let rec={version:0,totpEnabled:true,totpSecret:'JBSWY3DPEHPK3PXP',passkeys:[],secondaryEmailVerified:false,backupCodes:[{hash:backupHash(backup)},{hash:backupHash(supplemental)}]};
const aliases=(stubs)=>({name:'fixture-boundaries',setup(b){
 b.onResolve({filter:/^(next\/navigation|next\/server|@\/)/},args=>{
  if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'fixtures'};
  if(args.path.startsWith('@/'))return b.resolve('./src/'+args.path.slice(2),{resolveDir:source,kind:'import-statement'});
 });
 b.onLoad({filter:/.*/,namespace:'fixtures'},args=>({contents:stubs[args.path],resolveDir:process.cwd()}));
}});
const browserStubs={
 'next/navigation':"export const useRouter=()=>({replace(path){location.replace(path)}})",
 '@/hooks/use-toast':"export const useToast=()=>({toast(){}});",
 '@/components/layout/auth-frame':"export const AuthFrame=({children})=>children;",
 '@/components/security/turnstile-widget':"import {useEffect} from 'react';export function TurnstileWidget({onToken,resetKey}){useEffect(()=>onToken('fixture-turnstile-pass'),[resetKey,onToken]);return null}",
};
const serverStubs={
 'next/server':`const s=require(${JSON.stringify(npm+'/next/server')});export const NextRequest=s.NextRequest;export const NextResponse=s.NextResponse;export const after=()=>{};`,
 '@/lib/cache/upstash':"export const isUpstashConfigured=false;export const hashKey=(x)=>x;export const enforceRateLimit=async()=>{throw new Error('not configured');};",
 '@/lib/turnstile':"export const verifyTurnstileToken=async ({token,expectedAction})=>({ok:token==='fixture-turnstile-pass'&&expectedAction==='mail-login'});",
 '@/lib/governance-engine':"export const sendSecurityEvent=async()=>{};export const emitSiemAuditEvent=async()=>{};",
 '@/lib/webauthn-verify':"export const resolveExpectedRpId=()=>{throw new Error('not exercised')};export const verifyPasskeyAssertion=resolveExpectedRpId;export const verifyPasskeyRegistration=resolveExpectedRpId;",
};
await esbuild.build({entryPoints:['browser.tsx'],bundle:true,outfile:'browser.js',nodePaths:[npm],platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[aliases(browserStubs)]});
await esbuild.build({entryPoints:['server.ts'],bundle:true,outfile:'server.cjs',nodePaths:[npm],platform:'node',format:'cjs',plugins:[aliases(serverStubs)],external:[npm+'/next/server']});
const routes=require('./server.cjs');
const browserJs=await readFile('browser.js');
const attempts=[], counts=new Map();
const setupHtml='<!doctype html><html><body><div id="root"></div><script src="/browser.js"></script></body></html>';
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,origin);
 const route=url.pathname;
 const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
 try {
  if(route==='/login'||route==='/mail/inbox'){
   res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});return res.end(setupHtml);
  }
  if(route==='/browser.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(browserJs);}
  const bytes=[];
  for await(const c of req)bytes.push(c);
  const body=Buffer.concat(bytes), json=()=>JSON.parse(body.toString('utf8'));
  if(route.startsWith('/api/mail/v1/')){
   assert.equal(req.headers.authorization,'Bearer '+secret);
   if(route.endsWith('/security-state')){
    const v=json();
    if(v.action==='limit'){
     let n=(counts.get(v.key)||0)+1;counts.set(v.key,n);
     return reply(200,{ok:true,allowed:n<=v.maxRequests,retryAfterSec:1,windowEnd:Date.now()+60000});
    }
    if(v.action==='clear-limit'){counts.delete(v.key);return reply(200,{ok:true});}
    throw Error('Unexpected security-state action '+v.action);
   }
   if(route.endsWith('/auth')){
    const x=json();
    if(x.email!==user.primaryEmail||x.password!==password)return reply(401,{ok:false,error:'Authentication failed. Please check your credentials.'});
    return reply(200,{ok:true,mailbox:user,organization:org,mfa:{enabled:true,methods:['totp']}});
   }
   if(route.endsWith('/mfa')){
    if(req.method==='GET'){
     assert.equal(url.searchParams.get('userId'),user.id);
     return reply(200,{ok:true,enforceMfa:true,record:rec});
    }
    assert.equal(req.method,'PUT');const v=json();assert.equal(v.userId,user.id);
    if(v.version!==rec.version)return reply(409,{ok:false});
    rec={...v.record,version:rec.version+1};
    return reply(200,{ok:true});
   }
   if(route.endsWith('/session')){
    assert.equal(url.searchParams.get('userId'),user.id);
    return reply(200,{ok:true,active:true,mailbox:user,organization:org});
   }
   throw Error('Unexpected control-plane route '+route);
  }
  const fn=route==='/api/auth/login'?routes.signIn:route==='/api/auth/me'?routes.me:route==='/api/auth/mfa'?(req.method==='GET'?routes.readMfa:routes.checkMfa):null;
  if(!fn)return reply(404,{ok:false});
  const nr=new NextRequest(url,{method:req.method,headers:req.headers,...(body.length?{body}: {})});
  const rr=await fn(nr);
  attempts.push([req.method,route,rr.status]);
  for(const [k,v] of rr.headers)if(k!=='set-cookie')res.setHeader(k,v);
  const cookies=rr.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);
  res.writeHead(rr.status);return res.end(Buffer.from(await rr.arrayBuffer()));
 }catch(e){ console.error('fixture failure:',e.message);return reply(500,{ok:false,error:'fixture failure'}); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
process.env.REVLET_CONTROL_PLANE_URL=origin;
const browser=await chromium.launch({executablePath:process.env.CHROME||resolve('../r4-web-browser-tools/browsers/chromium_headless_shell-1194/chrome-linux/headless_shell'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const signIn=async(page,value)=>{
 await page.locator('#email').fill(user.primaryEmail);
 await page.locator('#password').fill(value);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
};
const openBackup=async(page)=>{
 await page.getByRole('button',{name:'Try another way',exact:true}).click();
 await page.getByRole('button',{name:/Use a backup code/}).click();
};
const code=async(page,value)=>{
 await page.locator('#mail-backup-code').fill(value);
 await page.getByRole('button',{name:'Next',exact:true}).click();
};
try{
 const c=await browser.newContext();
 const p=await c.newPage();
 p.on('pageerror',e=>console.error('browser failure:',e.message));
 await p.goto(origin+'/login?next=%2Fmail%2Finbox');
 await signIn(p,password+' incorrect');
 await p.getByText('Authentication failed. Please check your credentials.',{exact:true}).waitFor();
 assert.equal((await c.cookies()).filter(v=>v.name==='revlet_mail_session').length,0);
 await signIn(p,password);
 await p.getByText('2-Step Verification',{exact:true}).waitFor();
 assert.equal((await c.cookies()).some(v=>v.name==='revlet_mail_session'&&v.httpOnly),true);
 const pending=await p.evaluate(async()=> (await fetch('/api/auth/me',{cache:'no-store'})).status);
 assert.equal(pending,403);
 await openBackup(p);
 await code(p,'NOTVALID9999');
 await p.getByText('Invalid or already used backup code.',{exact:true}).waitFor();
 assert.equal(rec.version,0);
 await code(p,backup);
 await p.waitForURL('**/mail/inbox');
 await p.getByText('Mailbox: '+user.primaryEmail,{exact:true}).waitFor();
 assert.equal(rec.version,1);
 assert.ok(rec.backupCodes[0].usedAt);
 await c.close();
 const second=await browser.newContext();
 const p2=await second.newPage();
 await p2.goto(origin+'/login?next=%2Fmail%2Finbox');
 await signIn(p2,password);
 await openBackup(p2);
 await code(p2,backup);
 await p2.getByText('Invalid or already used backup code.',{exact:true}).waitFor();
 assert.equal(rec.version,1);
 assert.equal(await p2.evaluate(()=>location.pathname),'/login');
 assert.equal(await p2.evaluate(async()=> (await fetch('/api/auth/me',{cache:'no-store'})).status),403);
 await second.close();
 console.log('PASS Chromium '+browser.version()+': wrong password rejects without cookie; correct password issues pending HttpOnly cookie; pending /me 403; wrong backup code rejected; valid backup code consumed and /me 200 displays mailbox identity; second fresh browser cannot replay used code and stays pending.');
 console.log(JSON.stringify(attempts));
}finally{await browser.close();server.close();}
