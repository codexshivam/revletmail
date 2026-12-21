import React from 'react';
import {createRoot} from 'react-dom/client';
import {AuthenticatedMailShell} from '@/components/webmail/authenticated-mail-shell';
const key='revletmail_cache_owner';
const canary='revlet_signature_member@alpha.test';
localStorage.setItem(key, JSON.stringify(['tenant-a','member-a','member@alpha.test',null]));
localStorage.setItem(canary, 'fixture-cache');
const mode = new URL(location.href).searchParams.get('scenario');
const root=createRoot(document.getElementById('root')!);
root.render(<AuthenticatedMailShell />);
function check(){
  if(mode==='recover'){
    const ready=document.querySelector('button');
    if(ready?.textContent?.trim()==='Try again'&&!document.body.dataset.retried){
      document.body.dataset.retried='true';
      if(location.pathname!=='/mail/inbox'||document.body.dataset.redirect||localStorage.getItem(canary)!=='fixture-cache'||document.querySelector('#mailbox'))return complete('fail-signed-in-outage-gate');
      ready.click();
    }
    const mailbox=document.querySelector('#mailbox');
    if(mailbox) return complete(mailbox.textContent==='member@alpha.test'&&document.body.dataset.retried==='true'&&!document.body.dataset.redirect&&localStorage.getItem(canary)==='fixture-cache'?'pass-recover':'fail-signed-in-recovery');
  } else if(document.body.dataset.redirect){
    const destination=document.body.dataset.redirect;
    const want=mode==='mfa'?'/login?mfa=1&next=%2Fmail%2Finbox%3Fscenario%3Dmfa':'/login?next=%2Fmail%2Finbox%3Fscenario%3Drevoked';
    return complete(destination===want&&!document.querySelector('#mailbox')&&localStorage.getItem(canary)===null?'pass-'+mode:'fail-'+mode+':'+destination);
  }
}
function complete(result){
  if(!document.body.dataset.result){observer.disconnect();document.body.dataset.result=result;}
}
const observer=new MutationObserver(check);
observer.observe(document.body,{childList:true,subtree:true,attributes:true});
