import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import plants from '../worker/plants.js';
const root = new URL('../', import.meta.url);
const assets = {};
for (const [file, type] of [['manifest.webmanifest', 'application/manifest+json'], ['index.html', 'text/html; charset=utf-8'], ['style.css', 'text/css; charset=utf-8'], ['iphone-wizard.js', 'text/javascript; charset=utf-8'], ['forest.js', 'text/javascript; charset=utf-8'], ['app.js', 'text/javascript; charset=utf-8']]) {
  // Version the image URLs as well: old PWA/browser caches may retain the three replaced sprites.
  assets['/' + file] = { type, body: (await readFile(new URL('web/' + file, root), 'utf8')).replace(/\.png(?=["'`])/g, '.png?v=plant-art-2.3.1') };
}
assets['/plants.js'] = { type: 'text/javascript; charset=utf-8', body: 'window.TongpinPlants = ' + JSON.stringify(plants) + ';' };
for (const { id: tree } of plants) assets['/assets/' + tree + '.png'] = {
  type: 'image/png', base64: true, body: (await readFile(new URL('web/assets/' + tree + '.png', root))).toString('base64'),
};
const source = await readFile(new URL('worker/index.js', root), 'utf8');
const plantSource = await readFile(new URL('worker/plants.js', root), 'utf8');
// The production frontend and Android package are shipped from this same origin.
async function bundleDirectory(relative) {
  let entries;
  try { entries = await readdir(new URL('web/' + relative + '/', root), {withFileTypes:true}); }
  catch(error) { if(error.code === 'ENOENT') return; throw error; }
  const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.apk':'application/vnd.android.package-archive','.json':'application/json; charset=utf-8','.sha256':'text/plain; charset=utf-8'};
  for(const entry of entries){const file=relative+'/'+entry.name;if(entry.isDirectory()){await bundleDirectory(file);continue;}
    const extension='.'+entry.name.split('.').at(-1),type=types[extension];if(!type)throw new Error('Unexpected public asset: '+file);
    const bytes=await readFile(new URL('web/'+file,root));const binary=['.webp','.apk'].includes(extension);
    assets['/'+file]={type,...(binary?{base64:true}:{}),body:binary?bytes.toString('base64'):bytes.toString('utf8')};
  }
}
await bundleDirectory('ui');
await bundleDirectory('assets/design');
await bundleDirectory('downloads');
const auth = await readFile(new URL('worker/auth.js', root), 'utf8');
const weather = await readFile(new URL('worker/weather.js', root), 'utf8');
if (!source.includes('/*ASSETS*/ {}')) throw new Error('Missing asset marker');
await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/worker.mjs', root), source.replace("import plants, { treeForMinutes } from './plants.js';", () => plantSource.replace('export default [', 'const plants = [').replace('export function treeForMinutes', 'function treeForMinutes')).replace("import { resolveSession, sessionCookie, accountAction } from './auth.js';", () => 'const { resolveSession, sessionCookie, accountAction } = (() => {'+auth.replace(/^export /gm,'')+';return {resolveSession,sessionCookie,accountAction};})();').replace("import { weatherRequest } from './weather.js';", () => 'const weatherRequest = (() => {\n' + weather.replace(/^export /gm, '') + '\nreturn weatherRequest;\n})();').replace('/*ASSETS*/ {}', () => JSON.stringify(assets)));
console.log('Built forest service with all local assets: ' + fileURLToPath(new URL('dist/worker.mjs', root)));
