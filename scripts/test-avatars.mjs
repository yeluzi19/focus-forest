import assert from 'node:assert/strict';
import {mkdtemp,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../server/database.mjs';
import worker from '../worker/index.js';
const root=process.env.FOREST_TEST_ROOT||fileURLToPath(new URL('../../../work/avatar-tests/',import.meta.url));await mkdir(root,{recursive:true});
const folder=await mkdtemp(root+'/run-'),{db,sqlite}=await openDatabase(folder+'/forest.sqlite'),jars={};let count=0;
async function call(who,action,body={}){const r=await worker.fetch(new Request('https://forest.test/api',{method:'POST',headers:{Origin:'https://forest.test','Content-Type':'application/json',Cookie:jars[who]||''},body:JSON.stringify({action,...body})}),{DB:db,FOREST_TEST:true});if(r.headers.get('set-cookie'))jars[who]=r.headers.get('set-cookie').split(';')[0];return r.json();}
const pass=s=>console.log('PASS avatar '+(++count)+': '+s);
try{
 await call('a','snapshot');await call('a','account_register',{username:'头像同步',password:'a'});await call('phone','account_login',{username:'头像同步',password:'a'});
 const prefs={minutes:45,tree:'maple',mode:'stopwatch',goalType:'阅读',customGoal:'',fontLarge:true};await call('a','preferences_update',{preferences:{...prefs,tree:'sakura'}});
 for(const avatar of ['white-plant','golden-plant','white-run','golden-run','white-winter','golden-winter']){const r=await call('a','avatar_update',{avatar,animated:true});assert(r.ok);assert.equal((await call('phone','snapshot')).me.preferences.avatar,avatar);}pass('All six avatars persist and synchronize to another signed-in session');
 await call('phone','avatar_update',{avatar:'golden-winter',animated:false});const saved=(await call('a','snapshot')).me.preferences;assert.equal(saved.avatarAnimated,false);for(const [k,v]of Object.entries(prefs))assert.equal(saved[k],v);pass('Motion toggle synchronizes without changing focus settings');
 await call('a','preferences_update',{preferences:{...prefs,minutes:25}});assert.equal((await call('phone','snapshot')).me.preferences.avatar,'golden-winter');pass('Updating older focus settings preserves avatar selection');
 await call('outsider','snapshot');assert.equal((await call('outsider','snapshot')).forest.members.some(m=>m.avatar==='golden-winter'),false);pass('Outsider receives no other forest members or avatars');
 const invitation=await call('a','invite_create');await call('b','snapshot');await call('b','invite_accept',{token:invitation.invitation.token,confirmSharing:true});const peer=(await call('b','snapshot')).forest.members.find(m=>!m.isMe);assert.equal(peer.avatar,'golden-winter');assert.equal(peer.avatarAnimated,false);pass('Confirmed partner sees only the chosen avatar and motion preference');
 for(const invalid of [{avatar:'https://other.test/x',animated:true},{avatar:'../x',animated:true},{avatar:'<svg>',animated:true},{avatar:'white-plant',animated:'false'},{avatar:'nope',animated:true}])assert.equal((await call('a','avatar_update',invalid)).ok,false);assert.equal((await call('a','snapshot')).me.preferences.avatar,'golden-winter');pass('Remote paths, injected markup and malformed values rejected without losing selection');
 await call('b','avatar_update',{avatar:'white-plant',animated:true,uid:'ignored'});assert.equal((await call('a','snapshot')).me.preferences.avatar,'golden-winter');pass('Changing avatar cannot overwrite partner identity');
 await call('a','avatar_update',{avatar:'default',animated:true});assert.equal((await call('phone','snapshot')).me.preferences.avatar,'default');pass('Original avatar can be restored across devices');
 console.log(count+' avatar integration checks passed.');
}finally{sqlite.close();}
