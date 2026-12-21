import { createServer } from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const [binary, port, cwd, probe] = process.argv.slice(2);
const token = 'local-synthetic-adapter-token';
let evaluations = 0;
let unavailable = false;
async function respond(req, res) {
  function reply(code, payload) {
    res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
  }
  if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + token) {
    reply(401, { error: 'Local fixture authorization required.' });
    return;
  }
  if (unavailable) {
    reply(503, { error: 'Local fixture unavailable.' });
    return;
  }
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  let body = '';
  for await (const data of req) {
    body += data;
    if (body.length > 32000) {
      reply(400, { error: 'Fixture request size exceeded.' });
      return;
    }
  }
  async function evalCommand(cmd) {
    const [verb, lua, nkeys, key, windowSec, limit] = cmd;
    if (cmd.length !== 6 || String(verb).toUpperCase() !== 'EVAL' || typeof lua !== 'string' ||
      String(nkeys) !== '1' || !/^ratelimit:release-one-login-redis-preflight:[a-f0-9]{32}$/.test(key) ||
      ![3,900].includes(Number(windowSec)) || ![1,8].includes(Number(limit))) {
      throw new Error('Unexpected fixture command.');
    }
    const result = await run(binary, ['-h', '127.0.0.1', '-p', port, '--json', ...cmd.map(String)]);
    evaluations++;
    return { result: JSON.parse(result.stdout) };
  }
  try {
    const json = JSON.parse(body);
    if (path === '/pipeline') reply(200, await Promise.all(json.map(evalCommand)));
    else if (path === '/') reply(200, await evalCommand(json));
    else reply(404, { error: 'Unknown fixture route.' });
  } catch {
    reply(400, { error: 'Local fixture rejected the Redis command.' });
  }
}
const server = createServer((req,res) => { void respond(req,res).catch(() => res.destroy()); });
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = 'http://127.0.0.1:' + server.address().port;
try {
  const invoke = () => new Promise((done) => {
    const child = spawn(process.execPath, ['--import','tsx',probe,'--approved-staging-origin',origin], {
      cwd, env: { ...process.env, UPSTASH_REDIS_REST_URL: origin, UPSTASH_REDIS_REST_TOKEN: token }, stdio: 'inherit',
    });
    child.once('exit', done);
  });
  const success = await invoke();
  if (success !== 0 || evaluations !== 17) throw new Error('Unexpected local Redis success evidence; EVAL count=' + evaluations);
  unavailable = true;
  const failure = await invoke();
  if (failure !== 1 || evaluations !== 17) throw new Error('Unavailable dependency did not fail closed.');
  console.log('LOCAL Redis: ' + evaluations + ' real EVAL calls; dependency outage exits nonzero.');
} finally {
  await new Promise((done) => server.close(done));
}
