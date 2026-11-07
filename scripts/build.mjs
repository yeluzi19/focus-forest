import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const assets={};
for(const [path,type] of [['index.html','text/html; charset=utf-8'],['style.css','text/css; charset=utf-8'],['app.js','text/javascript; charset=utf-8'],['weather.js','text/javascript; charset=utf-8']])assets['/'+path]={type,body:await readFile('web/'+path,'utf8')};
for(const tree of ['oak','pine','sakura'])assets['/assets/'+tree+'.png']={type:'image/png',base64:true,body:(await readFile('web/assets/'+tree+'.png')).toString('base64')};
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const source=await readFile('worker/index.js','utf8');
await writeFile('dist/server/index.js',source.replace('/*ASSETS*/ {}',()=>JSON.stringify(assets)));
await cp('.openai/hosting.json','dist/.openai/hosting.json');
console.log('Built single-module Worker with embedded app and images.');
