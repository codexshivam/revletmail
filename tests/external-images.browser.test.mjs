import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const browserPath = process.env.REVLET_TEST_CHROMIUM;
const tooling = process.env.REVLET_TEST_BROWSER_TOOLING;

test('email reader blocks external images until the recipient opts in for that message', {
  skip: !browserPath || !tooling ? 'Set REVLET_TEST_CHROMIUM and REVLET_TEST_BROWSER_TOOLING to run the isolated browser check.' : false,
}, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const require = createRequire(import.meta.url);
  const { build } = require(`${tooling}/esbuild`);
  const { chromium } = require(`${tooling}/playwright-core`);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5ioAAAAASUVORK5CYII=', 'base64');
  const fixture = await build({
    absWorkingDir: root,
    bundle: true,
    write: false,
    nodePaths: [tooling],
    tsconfigRaw: { compilerOptions: { jsx: 'react', baseUrl: '.', paths: { '@/*': ['./src/*'] } } },
    stdin: {
      loader: 'tsx',
      resolveDir: root,
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { SandboxedEmailBody } from './src/components/webmail/sandboxed-email-body';
        createRoot(document.getElementById('root')).render(<>
          <section aria-label="Message one">
            <SandboxedEmailBody
              html={'<img src="https://images.example.test/one.png" alt="One"><img src="cid:fixture" alt="Attached">'}
              attachments={[{ cid: 'fixture', sourceMessageId: 'message-one', blobId: 'fixture-blob', name: 'fixture.png' }]}
            />
          </section>
          <section aria-label="Message two">
            <SandboxedEmailBody html={'<img src="//images.example.test/two.png" alt="Two">'} />
          </section>
        </>);
      `,
    },
  });

  const localImages = [];
  const server = createServer((req, res) => {
    if (req.url === '/fixture.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(fixture.outputFiles[0].contents);
    } else if (req.url.startsWith('/api/mail/attachments?')) {
      localImages.push(req.url);
      res.writeHead(200, { 'content-type': 'image/png' }).end(png);
    } else if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><div id="root"></div><script src="/fixture.js"></script>');
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: browserPath,
      chromiumSandbox: process.env.REVLET_TEST_CHROMIUM_MODE !== 'isolated-container',
    });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const remoteRequests = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.origin === 'https://images.example.test') {
        remoteRequests.push(url.pathname);
        return route.fulfill({ body: png, contentType: 'image/png' });
      }
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin);
    const first = page.getByRole('region', { name: 'Message one' });
    const second = page.getByRole('region', { name: 'Message two' });
    const firstFrame = first.frameLocator('iframe');
    const secondFrame = second.frameLocator('iframe');
    const frameImage = (frame, alt) => frame.locator(`img[alt="${alt}"]`);

    const blockedOne = frameImage(firstFrame, 'One');
    const blockedTwo = frameImage(secondFrame, 'Two');
    assert.equal(await blockedOne.getAttribute('src'), null);
    assert.equal(await blockedTwo.getAttribute('src'), null);
    assert.match(await firstFrame.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'), /img-src 'self' data:;/);
    const inline = frameImage(firstFrame, 'Attached');
    assert.match(await inline.getAttribute('src'), /^\/api\/mail\/attachments\?/);
    await inline.evaluate(img => img.decode());
    assert.ok(localImages.some(path => path.includes('messageId=message-one')));
    assert.deepEqual(remoteRequests, []);

    await first.getByRole('button', { name: 'Show external images' }).click();
    await frameImage(firstFrame, 'One').evaluate(img => img.decode());
    assert.equal(await blockedTwo.getAttribute('src'), null);
    assert.deepEqual(remoteRequests, ['/one.png']);

    await first.getByRole('button', { name: 'Hide external images' }).click();
    await firstFrame.locator('img[alt="One"]:not([src])').waitFor({ state: 'attached' });
    assert.equal(await blockedTwo.getAttribute('src'), null);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
