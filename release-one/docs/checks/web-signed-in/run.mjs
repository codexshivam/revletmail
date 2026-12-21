import {createRequire} from 'node:module';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const npmHome=resolve(process.env.REVLET_NODE_MODULES||'../revlet-r1-remote/revlet/node_modules');
const sourceRoot=resolve(process.env.REVLET_SOURCE_ROOT||'.');
const require=createRequire(import.meta.url);const esbuild=require(npmHome+'/esbuild');
const missing={
  '@/lib/outbound-message-body':'export const buildOutboundMessageBody=()=>({})',
  '@/lib/html-sanitizer':'export const escapeHtmlText=(s)=>s;export const sanitizeEmailHtml=(s)=>s;',
  '@/lib/sanitize-error':'export const sanitizeUserError=(s)=>String(s);',
  '@/hooks/use-toast':'export const toast=()=>({dismiss(){}})',
  '@/components/ui/toast':'export const ToastAction=()=>null',
  '@/services/mail-directory-service':'export const StalwartAdminService={resolveSortedJmapIdentities:()=>[]}',
  '@/services/mail-dns-service':'export const AwsSesDnsService={generateSesDkimTokens:()=>[]}',
  '@/services/ephemeral-purge':'export const EphemeralPurgeEngine={}',
  'next/navigation':`export const useRouter=()=>({replace(to){document.body.dataset.redirect=to}});
  export const usePathname=()=>location.pathname;
  export const useSearchParams=()=>new URLSearchParams(location.search);`,
  '@/components/webmail/webmail-client':`import React from 'react';
  import {useRevletMail} from '@/context/revlet-mail-context';
  export function JmapWebmailClient(){const {currentUser}=useRevletMail();return React.createElement('div',{id:'mailbox'},currentUser.email);}`,
};
await esbuild.build({
 entryPoints:['fixture.tsx'], bundle:true, platform:'browser', format:'iife', outfile:'bundle.js', nodePaths:[npmHome], define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'local-fixture-boundaries',setup(b){
  b.onResolve({filter:/^(next\/navigation|@\/)/},args=>{
    if(Object.hasOwn(missing,args.path))return {path:args.path,namespace:'fixtures'};
    return b.resolve('./src/'+args.path.slice(2),{resolveDir:sourceRoot,kind:'import-statement'});
  });
  b.onLoad({filter:/.*/,namespace:'fixtures'},args=>({contents:missing[args.path],resolveDir:process.cwd()}));
 }}],
});
const js=await readFile('bundle.js');
const statusByScenario={recover:[503,200],revoked:[401],mfa:[403]};
const seen={recover:[],revoked:[],mfa:[]};
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 const mode=/fixture=([a-z]+)/.exec(req.headers.cookie||'')?.[1];
 if(u.pathname==='/mail/inbox'){
  const scenario=u.searchParams.get('scenario');
  res.writeHead(200,{'content-type':'text/html','set-cookie':'fixture='+scenario+'; HttpOnly; SameSite=Strict; Path=/'});
  return res.end('<!doctype html><html><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
 }
 if(u.pathname==='/bundle.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(js);}
 if(u.pathname==='/api/auth/me'){
  assert.ok(mode&&statusByScenario[mode]);
  const status=statusByScenario[mode][seen[mode].length]??200;
  seen[mode].push(status);
  res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',...(status===503?{'retry-after':'10'}:{})});
  return res.end(JSON.stringify(status===200?{ok:true,user:{orgId:'tenant-a',userId:'member-a',email:'member@alpha.test',role:'MEMBER'}}:{ok:false,mfaPending:status===403}));
 }
 if(u.pathname==='/api/mail/events'){res.writeHead(204);return res.end();}
 res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,emails:[]}));
});
await new Promise((r)=>server.listen(0,'127.0.0.1',r));
try{
 for(const mode of Object.keys(statusByScenario)){
  if (process.env.DOM_FIXTURE) {
   const {JSDOM}=require(resolve(process.env.FIXTURE_NODE_MODULES||'../r4-web-dom-tools/node_modules','jsdom'));
   const indexed=require(resolve(process.env.FIXTURE_NODE_MODULES||'../r4-web-dom-tools/node_modules','fake-indexeddb'));
   const url=`http://127.0.0.1:${server.address().port}/mail/inbox?scenario=${mode}`;
   const page=await fetch(url);
   const cookie=page.headers.get('set-cookie').split(';')[0];
   const dom=new JSDOM(await page.text(),{url,runScripts:'outside-only',pretendToBeVisual:true});
   try {
    dom.window.fetch=(input,init)=>fetch(new URL(input,url),{...init,headers:{...(init?.headers??{}),cookie}});
    dom.window.indexedDB=new indexed.IDBFactory();
    dom.window.EventSource=class { addEventListener(){} close(){} };
    dom.window.eval(js.toString('utf8'));
    for(let i=0;i<100&&!dom.window.document.body.dataset.result;i++)await new Promise(r=>setTimeout(r,25));
    assert.equal(dom.window.document.body.dataset.result,'pass-'+mode,dom.serialize());
    assert.deepEqual(seen[mode],statusByScenario[mode]);
    console.log('PASS (DOM)',mode,seen[mode].join(' → '));
   }finally{dom.window.close();}
   continue;
  }
  const profile=await mkdtemp(join(tmpdir(),'revlet-auth-fixture-chrome-'));
  try{
   const child=spawn(process.env.CHROME||'chromium',['--headless','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update','--no-first-run','--no-sandbox','--virtual-time-budget=10000','--user-data-dir='+profile,'--dump-dom',`http://127.0.0.1:${server.address().port}/mail/inbox?scenario=${mode}`],{stdio:['ignore','pipe','pipe']});
   let dom='',err='';child.stdout.on('data',x=>dom+=x);child.stderr.on('data',x=>err+=x);
   const timeout=setTimeout(()=>child.kill('SIGKILL'),25000);
   const code=await new Promise((r,j)=>{child.on('error',j);child.on('close',r)});clearTimeout(timeout);
   assert.equal(code,0,err.slice(-500));
   assert.match(dom,new RegExp('data-result="pass-'+mode+'"'),dom.slice(0,1200));
   assert.deepEqual(seen[mode],statusByScenario[mode]);
   console.log('PASS',mode,seen[mode].join(' → '));
  }finally{await rm(profile,{recursive:true,force:true});}
 }
}finally{server.close();}
