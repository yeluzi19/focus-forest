import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import nodeHttp from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import plants from '../worker/plants.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'tongpin-server-test-'));
const dataFile = resolve(work, 'forest.sqlite');
const listener = net.createServer(); listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
const port = listener.address().port; await new Promise(r => listener.close(r));
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', PUBLIC_ORIGIN: 'https://forest.example.com', DATA_FILE: dataFile };
let child, output = '', count = 0;
async function start() {
  output = ''; child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', b => output += b); child.stderr.on('data', b => output += b);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (output.includes('Forest service ready')) return;
    if (child.exitCode !== null) throw new Error(output);
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('Server did not start: ' + output);
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
}
async function runNode(args, overrides = {}) {
  const p = spawn(process.execPath, args, { cwd: root, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = ''; p.stdout.on('data', b => stdout += b); p.stderr.on('data', b => stderr += b);
  const [code] = await once(p, 'exit'); return { code, stdout, stderr };
}
async function http(path, options = {}) {
  return new Promise((accept, reject) => {
    const req = nodeHttp.request({ host: '127.0.0.1', port, path, method: options.method || 'GET', headers: { Host: 'forest.example.com', ...options.headers } }, res => {
      const parts = []; res.on('data', b => parts.push(b)); res.on('end', () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        accept(new Response(options.method === 'HEAD' ? null : Buffer.concat(parts), { status: res.statusCode, headers }));
      }); res.on('error', reject);
    });
    req.on('error', reject); req.end(options.body);
  });
}
const cookies = {};
async function api(who, action, payload = {}) {
  const res = await http('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.PUBLIC_ORIGIN, Cookie: cookies[who] || '' }, body: JSON.stringify({ action, ...payload }) });
  const set = res.headers.get('set-cookie');
  if (set) { assert(set.includes('; Secure;')); assert(set.includes('HttpOnly')); assert(!set.includes('Domain=')); cookies[who] = set.split(';')[0]; }
  const body = await res.json(); assert(body.ok, body.error); return body;
}
async function check(name, fn) { await fn(); count++; console.log('PASS server ' + count + ': ' + name); }
let a, b, tree;
try {
  await start();
  await check('HTTPS public origin is mandatory at startup', async () => {
    for (const invalid of ['http://forest.example.com', 'https://user:pass@forest.example.com', 'https://forest.example.com/path']) {
      const result = await runNode(['server/index.mjs'], { PUBLIC_ORIGIN: invalid }); assert.notEqual(result.code, 0); assert(result.stderr.includes('PUBLIC_ORIGIN'));
    }
  });
  await check('database health, bundled assets, HEAD and security headers', async () => {
    const health = await http('/healthz'); assert.equal(health.status, 200); assert.equal((await health.json()).service, 'tongpin-forest'); assert.equal(health.headers.get('set-cookie'), null);
    assert.equal((await runNode(['server/healthcheck.mjs'])).code, 0);
    const page = await http('/'); assert((await page.text()).includes('各自专注')); assert(page.headers.get('content-security-policy').includes("connect-src 'self'"));
    assert.equal((await http('/app.js?v=shared-forest-2.0.1')).status, 200);
    assert.equal((await http('/assets/oak.png')).status, 200);
    assert((await (await http('/plants.js')).text()).includes('lavender'));
    for (const plant of plants) {
      const asset = await http('/assets/' + plant.id + '.png');
      assert.equal(asset.status, 200);assert.equal(asset.headers.get('content-type'), 'image/png');
      assert((await asset.arrayBuffer()).byteLength > 1000);
    }
    const head = await http('/', { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
    assert.equal((await http('/.env')).status, 404); assert.equal((await http('/data/forest.sqlite')).status, 404);
  });
  await check('Host spoofing and cross-origin writes are rejected', async () => {
    assert.equal((await http('/api', { headers: { Host: 'evil.example.com', 'X-Forwarded-Host': 'forest.example.com' } })).status, 421);
    assert.equal((await http('/api', { method: 'POST', headers: { Origin: 'https://evil.example.com', 'Content-Type': 'application/json' }, body: '{"action":"plant"}' })).status, 403);
    assert.equal((await http('/api')).status, 405);
    assert.equal((await http('/api', { method: 'POST', body: '{}' })).status, 415);
    assert.equal((await http('/\\[invalid')).status, 400);
    assert.equal((await http('/healthz')).status, 200);
  });
  await check('oversized request bodies are rejected before the database', async () => {
    assert.equal((await http('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(9000) })).status, 413);
  });
  await check('different clients join the same forest only with confirmation', async () => {
    a = await api('web', 'snapshot'); b = await api('partner', 'snapshot'); assert.notEqual(a.forest.id, b.forest.id);
    const invite = (await api('web', 'invite_create')).invitation.token;
    b = await api('partner', 'invite_accept', { token: invite, confirmSharing: true }); assert.equal(a.forest.id, b.forest.id);
    assert.equal((await api('web', 'snapshot')).forest.members.length, 2);
  });
  await check('a separate mobile cookie links identity and preserves the exact deadline', async () => {
    const device = (await api('web', 'device_create')).device.token;
    await api('mobile', 'device_restore', { token: device });
    tree = (await api('mobile', 'plant', { tree: 'pine', minutes: 25, goal: '不同设备同步' })).active;
    const web = await api('web', 'snapshot'); assert.equal(web.active.id, tree.id); assert.equal(web.active.endsAt, tree.endsAt);
    const partner = await api('partner', 'snapshot'); assert.equal(partner.active, null); assert.equal(partner.forest.members.find(x => !x.isMe).active.goal, '不同设备同步');
  });
  await check('independent concurrent trees share forest state and notify exits', async () => {
    const second = (await api('partner', 'plant', { tree: 'sakura', minutes: 45, goal: '伙伴自己的树' })).active;
    assert.notEqual(tree.endsAt, second.endsAt);
    await api('mobile', 'abandon', { id: tree.id }); const partner = await api('partner', 'snapshot');
    assert.equal(partner.active.id, second.id); assert(partner.notifications.length > 0);
    assert.equal((await api('web', 'snapshot')).records[0].status, 'abandoned');
  });
  await check('restart preserves membership, cookies and active sessions', async () => {
    const before = await api('partner', 'snapshot'); await stop(); await start();
    const after = await api('partner', 'snapshot'); assert.equal(after.forest.id, before.forest.id); assert.equal(after.active.id, before.active.id); assert.equal(after.active.endsAt, before.active.endsAt);
  });
  await check('deadline is settled by the server and seen on both clients', async () => {
    const sqlite = new DatabaseSync(dataFile); sqlite.prepare("UPDATE plantings SET ends_at=? WHERE status='growing'").run(Date.now() - 1000); sqlite.close();
    const partner = await api('partner', 'snapshot'); const web = await api('web', 'snapshot');
    assert.equal(partner.active, null); assert.equal(partner.records[0].status, 'completed'); assert.equal(web.forest.totals.trees, 1);
  });
  await check('online backup restores identities and records, and never overwrites an existing file', async () => {
    const backup = resolve(work, 'backup.sqlite'); const result = await runNode(['server/backup.mjs', backup]); assert.equal(result.code, 0, result.stderr);
    const saved = new DatabaseSync(backup, { readOnly: true }); assert.equal(saved.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); assert.equal(saved.prepare('SELECT count(*) AS n FROM visitors').get().n, 2); saved.close();
    assert.notEqual((await runNode(['server/backup.mjs', backup])).code, 0);
    const restored = resolve(work, 'restored.sqlite'); await copyFile(backup, restored);
    await stop(); env.DATA_FILE = restored; await start();
    const web = await api('web', 'snapshot'); const partner = await api('partner', 'snapshot');
    assert.equal(web.forest.id, a.forest.id); assert.equal(web.forest.members.length, 2); assert.equal(web.records[0].status, 'abandoned');
    assert.equal(partner.records[0].status, 'completed');
    await stop(); env.DATA_FILE = dataFile; await start();
  });
  await check('modifying a published migration prevents unsafe startup', async () => {
    await stop(); const sqlite = new DatabaseSync(dataFile); sqlite.exec("UPDATE __forest_migrations SET sha256='changed'"); sqlite.close();
    const result = await runNode(['server/index.mjs']); assert.notEqual(result.code, 0); assert(result.stderr.includes('Applied migration changed'));
  });
  console.log('\n' + count + ' production-adapter HTTP checks passed. These are local tests, not mainland network verification.');
} finally { await stop(); }
