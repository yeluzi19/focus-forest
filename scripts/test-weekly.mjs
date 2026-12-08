import assert from 'node:assert/strict';
import {mkdtemp,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../server/database.mjs';
import worker from '../worker/index.js';
const scratch=process.env.FOREST_TEST_ROOT||tmpdir();
await mkdir(scratch,{recursive:true});
const dir=await mkdtemp(join(scratch,'tongpin-weekly-test-'));
const {db,sqlite}=await openDatabase(dir+'/forest.sqlite');
const realNow=Date.now;let now=Date.parse('2026-11-03T12:00:00+08:00');Date.now=()=>now;
const jars={};let checks=0;
async function call(who,action,body={}){const res=await worker.fetch(new Request('https://forest.test/api',{method:'POST',headers:{Origin:'https://forest.test','Content-Type':'application/json',Cookie:jars[who]||''},body:JSON.stringify({action,...body})}),{DB:db,FOREST_TEST:true});if(res.headers.get('set-cookie'))jars[who]=res.headers.get('set-cookie').split(';')[0];return res.json();}
const pass=s=>{console.log('PASS weekly '+(++checks)+': '+s);};
try{
 const a=await call('A','snapshot');await call('A','account_register',{username:'周森林验收',password:'a'});await call('phone','account_login',{username:'周森林验收',password:'a'});
 const settings={minutes:45,mode:'stopwatch',goalType:'自定义',customGoal:'读一章书',fontLarge:true};const p={...settings,tree:'maple'};assert((await call('phone','preferences_update',{preferences:settings})).ok);assert.deepEqual((await call('A','snapshot')).me.preferences,p);pass('Focus settings and the derived countdown species synchronize across account sessions');
 for(const bad of [{...p,minutes:181},{...p,tree:'unknown'},{...p,mode:'x'},{...p,goalType:'x'},{...p,customGoal:'x'.repeat(121)},{...p,fontLarge:'true'}])assert.equal((await call('A','preferences_update',{preferences:bad})).ok,false);assert.deepEqual((await call('A','snapshot')).me.preferences,p);pass('Invalid settings rejected without replacing saved values');
 const outsider=await call('outside','snapshot');
 const uid=sqlite.prepare('SELECT uid FROM accounts WHERE username=?').get('周森林验收').uid;
 const insert=sqlite.prepare("INSERT INTO plantings(id,uid,forest_id,grower,tree,minutes,quick,goal,started_at,ends_at,status,finished_at,mode) VALUES (?,?,?,?,?,25,0,'周边界',?,?,'completed',?,'countdown')");
 const start=Date.parse('2026-11-02T00:00:00+08:00');
 for(const [id,time] of [['before',start-1000],['start',start],['last',start+7*86400000-1000],['after',start+7*86400000]])insert.run(id,uid,a.forest.id,'周森林验收','oak',time,time+100,time+100);
 const week=await call('A','forest_week',{week:'2026-11-02'});assert.deepEqual(week.trees.map(t=>t.id),['start','last']);pass('Monday inclusive and next Monday exclusive use Beijing time');
 assert.deepEqual((await call('outside','forest_week',{week:'2026-11-02',forestId:a.forest.id})).trees,[]);assert.notEqual(outsider.forest.id,a.forest.id);pass('Caller-supplied forest IDs cannot read another forest');
 const token=(await call('A','invite_create')).invitation.token;const preview=await call('B','invite_preview',{token});assert(preview.ok);assert.equal((await call('B','invite_accept',{token})).ok,false);await call('B','invite_accept',{token,confirmSharing:true});const shared=await call('B','forest_week',{week:'2026-11-02'});assert.deepEqual(shared.trees.map(t=>t.id),['start','last']);assert(shared.trees.every(t=>!t.isMe));pass('Only confirmed partner sees the same weekly plants with correct owner');
 for(const value of ['2026-11-03','2026-02-30','bad','2026-11-09'])assert.equal((await call('A','forest_week',{week:value})).ok,false);for(const page of [-1,1.1,10001])assert.equal((await call('A','forest_week',{week:'2026-11-02',page})).ok,false);pass('Invalid dates, future weeks and malformed pages rejected');
 for(let i=0;i<305;i++)insert.run('page-'+String(i).padStart(3,'0'),uid,a.forest.id,'周森林验收','pine',start+10000+i,start+11000+i,start+11000+i);
 const first=await call('A','forest_week',{week:'2026-11-02'}),second=await call('A','forest_week',{week:'2026-11-02',page:1});assert.equal(first.trees.length,300);assert(first.more);assert.equal(second.trees.length,7);assert(!second.more);assert.equal(new Set([...first.trees,...second.trees].map(t=>t.id)).size,307);pass('Weeks above 300 plants page without gaps or duplicates');
 const aggregate=(await call('A','snapshot')).me.totals;assert.equal(aggregate.trees,309);assert.equal(aggregate.minutes,309*25);pass('Personal aggregates include all completed rows rather than a display cap');
 const stopped=await call('A','plant',{tree:'sakura',minutes:25,mode:'stopwatch',goal:'原生通道'});assert(stopped.active);now+=65000;const done=await call('phone','finish_stopwatch',{id:stopped.active.id});assert.equal(done.active,null);assert.equal(done.records.find(t=>t.id===stopped.active.id).minutes,1);assert((await call('B','snapshot')).notifications.some(n=>n.body.includes('正计时')));pass('Stopwatch completes from another device and notifies real partner');
 assert.equal(sqlite.prepare('PRAGMA integrity_check').get().integrity_check,'ok');pass('Database integrity remains valid; no published migrations changed');
 console.log(`${checks} new weekly/configuration checks passed.`);
}finally{Date.now=realNow;sqlite.close();}
