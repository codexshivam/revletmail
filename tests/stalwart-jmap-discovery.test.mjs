import assert from 'node:assert/strict';
import test from 'node:test';
import { getJmapSessionMetadata, stalwartFetch } from '../src/lib/mail-server-client.ts';

const origin = 'https://stalwart.stage.test';
function withMock(t, responses) {
  const before = {...process.env};
  process.env.STALWART_BASE_URL = origin;
  process.env.STALWART_ADMIN_USER = 'fixture-user';
  process.env.STALWART_ADMIN_TOKEN = 'fixture-password';
  t.after(() => {
    for (const name of ['STALWART_BASE_URL','STALWART_ADMIN_USER','STALWART_ADMIN_TOKEN']) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    calls.push({url,options});
    assert.ok(responses.length,'unexpected additional provider call');
    return responses.shift();
  });
  return calls;
}
const response = () => Response.json({apiUrl:origin+'/jmap/'});
const redirect = (status,location) => new Response(null,{status,headers:{location}});

test('ordinary discovery response needs only one provider request', async t => {
  const calls = withMock(t,[response()]);
  assert.equal((await getJmapSessionMetadata()).apiUrl,origin+'/jmap/');
  assert.deepEqual(calls.map(x=>x.url),[origin+'/.well-known/jmap']);
});
test('follow exactly one 307 or 308 to the fixed canonical endpoint', async t => {
  for (const status of [307,308]) {
    await t.test(String(status),async sub => {
      const calls = withMock(sub,[redirect(status,'/jmap/session'),response()]);
      assert.equal((await getJmapSessionMetadata()).apiUrl,origin+'/jmap/');
      assert.deepEqual(calls.map(x=>[x.url,x.options.method,x.options.redirect]),[
        [origin+'/.well-known/jmap','GET','manual'],[origin+'/jmap/session','GET','error'],
      ]);
      assert.equal(calls[0].options.headers.Authorization,calls[1].options.headers.Authorization);
    });
  }
});
test('noncanonical discovery redirect remains a failed discovery', async t => {
  const calls = withMock(t,[redirect(307,'/unexpected')]);
  await assert.rejects(getJmapSessionMetadata(),/JMAP session HTTP 307/);
  assert.equal(calls.length,1);
});
test('regular Stalwart calls still use redirect rejection', async t => {
  const calls = withMock(t,[response()]);
  await stalwartFetch(origin+'/jmap/',{method:'POST'});
  assert.equal(calls[0].options.redirect,'error');
});
