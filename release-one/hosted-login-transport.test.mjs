import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { loopbackOrigin, probe } from './hosted-login-transport.mjs';
test('only explicit loopback origins; rejects URLs with secrets or paths', () => {
  assert.equal(loopbackOrigin('http://127.0.0.1:9000'), 'http://127.0.0.1:9000');
  for (const bad of ['https://revlet.me', 'http://localhost', 'http://127.0.0.1:9000/path',
    'http://user:pass@localhost:9000', 'http://localhost:9000/?q=secret']) {
    assert.throws(() => loopbackOrigin(bad));
  }
});
test('distinguishes initial HTTP 500, warmed HTML 200 and TLS mismatch', async (t) => {
  let count = 0;
  const instance = createServer((req, response) => {
    assert.equal(req.url, '/login');
    assert.equal(req.headers.cookie, undefined);
    response.writeHead(++count === 1 ? 500 : 200, { 'Content-Type': 'text/html' });
    response.end('synthetic response never captured');
  });
  await new Promise((done) => instance.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => instance.close(done)));
  const port = instance.address().port;
  const cold = await probe('http://127.0.0.1:' + port, 'WEBMAIL_LOGIN');
  assert.equal(cold.kind, 'http');
  assert.equal(cold.status, 500);
  assert.equal(cold.ok, false);
  const warm = await probe('http://127.0.0.1:' + port, 'WEBMAIL_LOGIN');
  assert.equal(warm.status, 200);
  assert.equal(warm.ok, true);
  assert.equal('body' in warm, false);
  const wrongScheme = await probe('https://127.0.0.1:' + port, 'WEBMAIL_LOGIN');
  assert.equal(wrongScheme.kind, 'transport');
  assert.equal(wrongScheme.ok, false);
  assert.equal(count, 2);
});
