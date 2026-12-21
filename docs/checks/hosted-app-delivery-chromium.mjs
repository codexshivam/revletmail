// Local harness test, not a hosted acceptance receipt.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { browserRequest, runDelivery } from './hosted-app-delivery.mjs';

const sender = {email:'sender@alpha.test',orgId:'test-alpha'};
const recipient = {email:'recipient@beta.test',orgId:'test-beta'};
const submissions = new Map();
let calls = 0, failures = 0, origin;
const server = createServer(async (req,res) => {
  const send = (body,status=200) => {
    res.writeHead(status, {'Content-Type':'application/json'});
    res.end(JSON.stringify(body));
  };
  try {
    const url = new URL(req.url, origin);
    if (url.pathname === '/fixture/sender' || url.pathname === '/fixture/recipient') {
      const role = url.pathname.split('/').at(-1);
      res.writeHead(200, {'Content-Type':'text/html',
        'Set-Cookie':'fixtureRole='+role+'; HttpOnly; SameSite=Strict; Path=/'});
      res.end('<!doctype html><title>Synthetic fixture</title>');
      return;
    }
    if (url.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    const role = req.headers.cookie?.split('=').at(-1);
    if (url.pathname === '/api/auth/me') {
      assert.ok(['sender','recipient'].includes(role));
      return send({ok:true,user:role === 'sender' ? sender : recipient});
    }
    assert.equal(url.pathname,'/api/mail/emails');
    if (req.method === 'POST') {
      assert.equal(role,'sender');
      assert.equal(req.headers.origin,origin);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      assert.deepEqual(body.to,[recipient.email]);
      assert.equal(body.fromEmail,sender.email);
      const previous = submissions.get(body.submissionId);
      if (previous) assert.deepEqual(previous,body);
      else submissions.set(body.submissionId,body);
      calls++;
      return send({ok:true,submissionId:'provider-fixture',deliveryState:'queued'});
    }
    assert.equal(role,'recipient');
    const emails = [...submissions.values()].map(body => ({
      id:'local-fixture-message',subject:body.subject,bodyText:body.bodyText,
    }));
    return send({ok:true,emails,hasMore:false});
  } catch {
    failures++;
    send({ok:false},500);
  }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  const { chromium } = await import(pathToFileURL(process.env.REVLET_R1_PLAYWRIGHT_MODULE).href);
  browser = await chromium.launch({executablePath:process.env.REVLET_R1_CHROME_PATH || undefined});
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await first.goto(origin+'/fixture/sender');
  await second.goto(origin+'/fixture/recipient');
  const receipt = await runDelivery({
    sender:sender.email, senderOrg:sender.orgId, recipient:recipient.email, recipientOrg:recipient.orgId,
  }, {
    request:(role,path,payload)=>browserRequest(role === 'sender' ? first : second,origin,path,payload),
    poll:50, replayWindow:200, initialTimeout:1000,
  });
  assert.equal(receipt.providerSubmissionId,'provider-fixture');
  assert.equal(calls,2);
  assert.equal(submissions.size,1);
  assert.equal(failures,0);
  console.log('PASS local Chromium harness (two isolated HttpOnly contexts; same-origin POST; one fixture receipt after replay). Not hosted.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
