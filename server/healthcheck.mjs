import http from 'node:http';
const req = http.get({ host: '127.0.0.1', port: process.env.PORT || 4180, path: '/healthz', headers: { Host: new URL(process.env.PUBLIC_ORIGIN).host }, timeout: 3000 }, res => {
  res.resume(); process.exitCode = res.statusCode === 200 ? 0 : 1;
});
req.on('error', () => { process.exitCode = 1; });
req.on('timeout', () => req.destroy());
