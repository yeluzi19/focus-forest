import {execFileSync} from 'node:child_process';
import {copyFile, cp, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const frontend = new URL('../frontend/', import.meta.url);
const web = new URL('../web/', import.meta.url);
const options = {cwd: fileURLToPath(frontend), stdio: 'inherit'};

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], options);
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], options);

await mkdir(new URL('ui/assets/', web), {recursive: true});
await cp(new URL('dist/assets/', frontend), new URL('ui/assets/', web), {recursive: true});
await copyFile(new URL('dist/index.html', frontend), new URL('index.html', web));
