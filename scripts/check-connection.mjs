// Run on a mainland computer/network. This does not create or inspect identities.
const raw = process.argv[2];
let url;
try { url = new URL(raw); } catch { throw new Error('Usage: node scripts/check-connection.mjs https://your-forest-domain'); }
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
  throw new Error('Use only your trusted HTTPS origin');
let failed = false;
for (const path of ['/healthz', '/', '/app.js?v=shared-forest-2.0.1', '/assets/oak.png']) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(path, url), { signal: AbortSignal.timeout(12000), redirect: 'error' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    if (path === '/healthz') {
      const health = await response.json(); if (!health.ok || health.service !== 'tongpin-forest') throw new Error('Not this forest service');
    } else await response.arrayBuffer();
    console.log('PASS ' + path + ' ' + Math.round(performance.now() - started) + 'ms');
  } catch (error) {
    failed = true; console.log('FAIL ' + path + ': ' + (error.cause?.code || error.message));
  }
}
console.log('This checks only the network and time of this computer. Also test the two phones on different mainland networks.');
process.exitCode = failed ? 1 : 0;
