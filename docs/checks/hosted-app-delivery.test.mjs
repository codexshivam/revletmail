import assert from 'node:assert/strict';
import test from 'node:test';
import { config, runDelivery } from './hosted-app-delivery.mjs';

const env = {
  REVLET_R1_ISOLATED_MAIL_ACK:'approved-synthetic-only',
  REVLET_R1_WEBMAIL_ORIGIN:'http://127.0.0.1:9003',
  REVLET_R1_SENDER:'sender@alpha.test', REVLET_R1_RECIPIENT:'recipient@beta.test',
  REVLET_R1_SENDER_ORG:'synthetic-alpha', REVLET_R1_RECIPIENT_ORG:'synthetic-beta',
};
const cfg = config(env);
const subject = 'Revlet Release One fixture';
const message = { id:'m-1', subject, bodyText:'Synthetic staging delivery fixture\r\n' };

function harness(opts = {}) {
  let epoch = 0, sends = 0, reads = 0;
  const sent = [];
  const ok = fields => ({status:200, body:{ok:true, ...fields}});
  const request = async (role, path, body) => {
    if (path === '/api/auth/me') {
      const email = role === 'sender' ? cfg.sender : cfg.recipient;
      const orgId = role === 'sender' ? cfg.senderOrg : cfg.recipientOrg;
      return ok({user:{email,orgId:opts.wrongOrg ? 'other-org' : orgId,mfaPending:!!opts.pending}});
    }
    const url = new URL(path, cfg.origin);
    assert.equal(url.pathname, '/api/mail/emails');
    if (body) {
      assert.equal(role,'sender');
      sends++;
      sent.push(body);
      return opts.ambiguous ? { status: 0 } : ok({
        submissionId: sends > 1 && opts.replayChanged ? 'other-sub' : 'provider-sub',
        deliveryState:'queued',
      });
    }
    assert.equal(role,'recipient');
    if (url.searchParams.has('id')) {
      assert.equal(url.searchParams.get('id'), message.id);
      return ok({emails:[{...message, bodyText:opts.badBody ? 'unrelated' : message.bodyText}],hasMore:false});
    }
    assert.equal(url.searchParams.get('q'), 'subject:"' + subject + '"');
    reads++;
    return ok({emails:opts.preexisting || (sends && !opts.noDelivery) ?
      (sends > 1 && opts.duplicate ? [message,{...message,id:'m-2'}] : [message]) : [],
    hasMore:!!opts.truncated});
  };
  return { sent, reads:()=>reads, execute:()=>runDelivery(cfg,{
    request, runId:'fixture', now:()=>epoch, wait:async dt=>{epoch+=dt;},
    initialTimeout:100, replayWindow:30, poll:10,
  }) };
}

test('staging allowlist rejects public origin, deceptive loopback, missing acknowledgement and non-synthetic accounts', () => {
  for (const url of ['https://mail.revlet.me', 'http://127.0.0.1:9003@revlet.me', 'http://127.0.0.1:9003/path']) {
    assert.throws(()=>config({...env,REVLET_R1_WEBMAIL_ORIGIN:url}),/loopback/);
  }
  assert.throws(()=>config({...env,REVLET_R1_ISOLATED_MAIL_ACK:''}),/acknowledgement/);
  assert.throws(()=>config({...env,REVLET_R1_RECIPIENT:'owner@revlet.me'}),/disposable/);
});
test('observes receipt and repeats exactly the same operation during a bounded window', async () => {
  const h = harness();
  const receipt = await h.execute();
  assert.equal(h.sent.length,2);
  assert.deepEqual(h.sent[0],h.sent[1]);
  assert.deepEqual(h.sent[0].to,[cfg.recipient]);
  assert.equal(receipt.providerSubmissionId,'provider-sub');
  assert.equal(receipt.replayWindowMs,30);
  assert.ok(h.reads() >= 5);
});
test('mismatched organization or pending MFA stops before submission', async () => {
  for (const opts of [{wrongOrg:true},{pending:true}]) {
    const h = harness(opts);
    await assert.rejects(h.execute(),/expected disposable fixture/);
    assert.equal(h.sent.length,0);
  }
});
test('pre-existing mail and incomplete result stop before submission', async () => {
  for (const opts of [{preexisting:true},{truncated:true}]) {
    const h = harness(opts);
    await assert.rejects(h.execute(),/pre-existing|incomplete/);
    assert.equal(h.sent.length,0);
  }
});
test('unknown or delayed first submission is not replayed', async () => {
  for (const opts of [{noDelivery:true},{ambiguous:true},{badBody:true}]) {
    const h = harness(opts);
    await assert.rejects(h.execute(),/no matching receipt|first application submission|body did not match/);
    assert.equal(h.sent.length,1);
  }
});
test('duplicate delivery and a changed submission reference fail replay', async () => {
  for (const opts of [{duplicate:true},{replayChanged:true}]) {
    const h = harness(opts);
    await assert.rejects(h.execute(),/receipt count or ID changed|different provider/);
    assert.equal(h.sent.length,2);
  }
});
