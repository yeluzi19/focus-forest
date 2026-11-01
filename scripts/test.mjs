import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
const sqlite=new DatabaseSync(':memory:');sqlite.exec(await readFile('drizzle/0000_forest.sql','utf8'));
const db={
  prepare(sql){
    return {bind(...args){
      return {
        async all(){return {results:sqlite.prepare(sql).all(...args)};},
        async first(){return sqlite.prepare(sql).get(...args)||null;},
        async run(){const r=sqlite.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};}
      };
    }};
  },
  async batch(statements){return Promise.all(statements.map(s=>s.run()));}
};
const jars={};
async function call(who,action,payload={}){const response=await worker.fetch(new Request('https://forest.test/api',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://forest.test',Cookie:jars[who]||''},body:JSON.stringify({action,...payload})}),{DB:db});jars[who]=response.headers.get('Set-Cookie').split(';')[0];return response.json();}
const host=await call('host','create',{minutes:25,tree:'oak',mode:'team',name:'房主',quick:true});assert(host.ok);const code=host.room.code;
assert.equal((await call('outsider','get',{code})).ok,false);
assert.equal((await call('host','start',{code})).ok,false);
assert((await call('friend','join',{code,name:'朋友'})).ok);
assert.equal((await call('friend','start',{code})).ok,false);
assert.equal((await call('host','start',{code})).ok,false);
await call('friend','ready',{code});
const started=await call('host','start',{code});assert(started.ok);assert.equal(started.room.status,'growing');
assert.equal((await call('late','join',{code})).ok,false);
const friendView=await call('friend','get',{code});assert.equal(friendView.room.endsAt,started.room.endsAt);assert(!JSON.stringify(friendView.room).includes('forest_id'));
await call('friend','giveup',{code});
const realNow=Date.now;Date.now=()=>started.room.endsAt+100;
const finished=await call('host','get',{code});assert.equal(finished.room.status,'finished');
await call('host','get',{code});
const h=await call('host','stats'),f=await call('friend','stats');
assert.equal(h.records.length,1);assert.equal(f.records.length,1);assert(h.records[0].success);assert(!f.records[0].success);assert.equal(h.records[0].minutes,0);
Date.now=realNow;
const cap=await call('cap','create',{minutes:15,tree:'pine',mode:'team',name:'C'});const c=cap.room.code;
for(const n of ['a','b','c'])assert((await call(n,'join',{code:c,name:n})).ok);
assert.equal((await call('d','join',{code:c})).ok,false);
assert.equal((await call('host','create',{minutes:1,tree:'oak'})).ok,false);
console.log('PASS: shared room, member privacy, readiness, host authorization, server clock, late join, independent give-up, idempotent settlement, capacity, input validation.');
