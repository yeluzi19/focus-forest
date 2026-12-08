// Run behind the supplied HTTPS reverse proxy. No forwarded URL or IP is trusted.
import http from 'node:http';
import { resolve } from 'node:path';
import { openDatabase } from './database.mjs';
import worker from '../dist/worker.mjs';

export function publicOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('PUBLIC_ORIGIN must be your HTTPS origin'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash)
    throw new Error('PUBLIC_ORIGIN requires HTTPS, standard port and no path/query/credentials');
  return url.origin;
}
const origin = publicOrigin(process.env.PUBLIC_ORIGIN);
const hostname = new URL(origin).hostname;
const port = Number(process.env.PORT || 4180);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const { db, sqlite } = await openDatabase(resolve(process.env.DATA_FILE || 'data/forest.sqlite'));
let closing = false, inFlight = 0, minute = 0, apiCount = 0, weatherCount = 0;
const security = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store', 'Strict-Transport-Security': 'max-age=31536000',
};
const reply = (res, code, message) => { res.writeHead(code, { ...security, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(message); };
const server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
  if (closing) { reply(res, 503, 'Restarting'); return; }
  // Checking the actual Host rather than X-Forwarded-Host also blocks DNS rebinding.
  if (![hostname, hostname + ':443'].includes((req.headers.host || '').toLowerCase())) { reply(res, 421, 'Invalid host'); return; }
  if (!req.url?.startsWith('/') || req.url.startsWith('//')) { reply(res, 400, 'Invalid path'); return; }
  let url;
  try { url = new URL(req.url, origin); } catch { reply(res, 400, 'Invalid path'); return; }
  if (url.origin !== origin) { reply(res, 400, 'Invalid origin'); return; }
  if (url.pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) {
    try { sqlite.prepare('SELECT 1').get(); res.writeHead(200, { ...security, 'Content-Type': 'application/json' }); res.end(req.method === 'HEAD' ? undefined : '{"ok":true,"service":"tongpin-forest","version":"2.7.2"}'); }
    catch { reply(res, 503, 'Database unavailable'); }
    return;
  }
  if (url.pathname !== '/api' && !['GET', 'HEAD'].includes(req.method)) { reply(res, 405, 'Method not allowed'); return; }
  if (inFlight >= 64) { reply(res, 503, 'Busy, retry shortly'); return; }
  const weather = url.pathname === '/api/weather' || url.pathname === '/api/weather/cities';
  if (weather || url.pathname === '/api' || url.pathname === '/iphone-focus') {
    const tick = Math.floor(Date.now() / 60000);
    if (tick !== minute) { minute = tick; apiCount = 0; weatherCount = 0; }
    if (weather ? ++weatherCount > 60 : ++apiCount > 600) {
      res.setHeader('Retry-After', '60'); reply(res, 429, 'Too many requests'); return;
    }
  }
  inFlight++;
  try {
    const declaredLength = req.headers['content-length'];
    if (declaredLength && Number(declaredLength) > 8192) { reply(res, 413, 'Request too large'); req.resume(); return; }
    let length = 0; const parts = [];
    for await (const part of req) {
      length += part.length;
      if (length > 8192) { reply(res, 413, 'Request too large'); req.resume(); return; }
      parts.push(part);
    }
    const headers = new Headers();
    for (const key of ['content-type', 'origin', 'cookie']) if (req.headers[key]) headers.set(key, req.headers[key]);
    const request = new Request(url, { method: req.method === 'HEAD' ? 'GET' : req.method, headers,
      ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(parts) } : {}),
    });
    const response = await worker.fetch(request, { DB: db });
    res.writeHead(response.status, { ...security, ...Object.fromEntries(response.headers) });
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch {
    // Never log cookies, invitation links, goals or raw request bodies.
    console.error('Request failed');
    if (!res.headersSent) reply(res, 500, 'Service temporarily unavailable'); else res.end();
  } finally { inFlight--; }
});
server.keepAliveTimeout = 5000;
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Forest service ready; canonical origin: ' + origin));
function stop() {
  if (closing) return; closing = true;
  server.close(() => { sqlite.close(); process.exit(0); });
  setTimeout(() => { server.closeAllConnections(); }, 10000).unref();
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);
