// Run from revlet under the Firestore and Storage emulators, using the Admin Center tsx loader.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {initializeApp} from '../../revlet/node_modules/firebase-admin/lib/app/index.js';
import {getFirestore} from '../../revlet/node_modules/firebase-admin/lib/firestore/index.js';

async function run(){
  for(const name of ['FIRESTORE_EMULATOR_HOST','FIREBASE_STORAGE_EMULATOR_HOST'])
    assert.match(process.env[name]||'',/^127\.0\.0\.1:\d+$/);
  const projectId='demo-revlet-release';
  Object.assign(process.env,{REVLET_SCAN_ORIGIN:'https://scanner.test',REVLET_SCAN_SECRET:randomUUID(),
    REVLET_MAIL_INTERNAL_SECRET:randomUUID(),TOKEN_ENCRYPTION_SECRET:randomUUID(),
    FIREBASE_STORAGE_BUCKET:projectId+'.appspot.com',STALWART_BASE_URL:'https://store.test',
    STALWART_ADMIN_USER:'fixture',STALWART_ADMIN_TOKEN:randomUUID()});
  const db=getFirestore(initializeApp({projectId}));
  const tenant=db.doc('organizations/gamma');
  const sender='one@gamma.test';
  const actor=tenant.collection('mailUsers').doc('one');
  await tenant.set({mailServiceActive:true,mailPlanTier:'pro',domain:'gamma.test'});
  await db.doc('mailDomainBindings/gamma.test').set({orgId:'gamma'});
  await actor.set({status:'active',primaryEmail:sender,stalwartAccountId:'account'});
  await tenant.collection('mailTransportRules').doc('external').set({ruleType:'moderate_external',enabled:true,name:'External'});
  const {evaluateOutboundGovernance}=await import('../../revlet/src/lib/mail-dlp-evaluator');
  const {prepareRelease}=await import('../../revlet/src/lib/quarantine-release');
  const realFetch=globalThis.fetch;
  let verdict='clean';
  const content=Buffer.from('Synthetic attachment');
  globalThis.fetch=async(url,init)=>{
    if(String(url).startsWith('http://127.0.0.1:'))return realFetch(url,init);
    if(String(url)==='https://store.test/jmap/download/account/blob/attachment')return new Response(content);
    if(String(url)==='https://store.test/jmap/upload/account/'){
      assert.deepEqual(Buffer.from(init?.body as Uint8Array),content);
      return Response.json({size:content.length,accountId:'account',blobId:'restored'});
    }
    assert.equal(String(url),'https://scanner.test/internal/mail-scan');
    if(verdict==='offline')return new Response(null,{status:503});
    return Response.json({verdict,sha256:createHash('sha256').update(init?.body as Uint8Array).digest('hex')});
  };
  try {
    const input={orgId:'gamma',actorUid:'one',senderEmail:sender,subject:'test',bodyText:'fixture',bodyHtml:'',
      recipients:['visible@beta.test','hidden@beta.test'],to:['visible@beta.test'],bcc:['hidden@beta.test'],
      attachments:[{name:'text.txt',size:content.length,blobId:'blob'}]};
    verdict='offline';
    assert.equal((await evaluateOutboundGovernance(input)).policyUnavailable,true);
    verdict='blocked';
    assert.equal((await evaluateOutboundGovernance(input)).allowed,false);
    verdict='clean';
    assert.equal((await evaluateOutboundGovernance(input)).quarantined,true);
    const rows=await tenant.collection('mailQuarantine').get();
    assert.equal(rows.size,1);
    const vault=rows.docs[0].get('vault');
    const release=()=>prepareRelease('gamma',sender,'account',vault);
    await actor.update({status:'suspended'});
    await assert.rejects(release(),/authorized/);
    await actor.update({status:'active'});
    verdict='offline';
    await assert.rejects(release(),/unavailable/);
    verdict='clean';
    const ready=await release();
    assert.deepEqual(ready.addresses,input.recipients);
    assert.deepEqual(ready.to,input.to);
    assert.equal(ready.files[0].blobId,'restored');
    await assert.rejects(release(),/Reconciliation/);
    await ready.finalize('synthetic');
    await assert.rejects(release(),/Reconciliation/);
    assert.equal((await tenant.collection('mailQuotaSubmissions').get()).size,1);
    console.log('Scanner failures, suspension, moderation, attachment bytes, envelope and quota replay passed');
  } finally {globalThis.fetch=realFetch;await db.terminate();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
