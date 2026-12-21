import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {adminAuth,adminDb} from './src/firebase/admin';
import {createSessionToken,LEGACY_SESSION_COOKIE_NAME} from '/web/src/lib/session';
async function run(){
const org='signed'+randomUUID().replaceAll('-',''),uid='user'+randomUUID().replaceAll('-',''),email=uid+'@alpha.test',password=randomUUID();
const orgref=adminDb.collection('organizations').doc(org);
await orgref.set({name:'Synthetic',domain:'alpha.test',mailServiceActive:true,status:'active',ownerId:uid});
await orgref.collection('mailUsers').doc(uid).set({primaryEmail:email,status:'active',role:'user',stalwartAccountId:'c'});
await adminAuth.createUser({uid,email,password,emailVerified:true});
try {
 const login=await fetch('http://127.0.0.1:29199/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert.equal(login.status,200);
 const {idToken}=await login.json();
 const admin=await fetch('http://127.0.0.1:9002/api/auth/mfa',{headers:{Authorization:'Bearer '+idToken}});
 console.log('admin signed-in MFA status',admin.status);assert.equal(admin.status,200);
 const session={userId:uid,email,orgId:org,role:'user',stalwartAccountId:'c',mfaVerified:true};
 const cookie=LEGACY_SESSION_COOKIE_NAME+'='+createSessionToken(session);
 const check=()=>fetch('http://127.0.0.1:9003/api/auth/me',{headers:{cookie},redirect:'manual'});
 const first=await check();console.log('web signed-in session',first.status);assert.equal(first.status,200);
 const pending=LEGACY_SESSION_COOKIE_NAME+'='+createSessionToken({...session,mfaPending:true,mfaVerified:false});
 const p=await fetch('http://127.0.0.1:9003/api/auth/me',{headers:{cookie:pending}});
 assert.equal(p.status,403);
 await orgref.collection('mailUsers').doc(uid).update({status:'suspended'});
 const revoked=await check();assert.equal(revoked.status,401);
 console.log('MFA pending',p.status,'suspended',revoked.status);
}finally{await adminAuth.deleteUser(uid);await adminDb.recursiveDelete(orgref);await adminDb.terminate();}


}
run().catch(e=>{console.error(e);process.exitCode=1});
