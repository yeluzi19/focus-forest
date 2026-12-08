// Portable Web Crypto; password derivation parameters follow OWASP PBKDF2 guidance.
const iterations=600000;
const hex=b=>[...new Uint8Array(b)].map(v=>v.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const reject=(message,status=400)=>{const e=new Error(message);e.status=status;e.authError=true;throw e;};
async function derive(password,salt,count=iterations){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:count},key,256));
}
function equal(a,b){let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
function password(value){if(typeof value!=='string'||value.length===0)reject('密码不能为空。');return value;}
function username(value){const name=String(value||'').normalize('NFKC').trim().toLowerCase();if(!/^[\p{L}\p{N}_-]{2,24}$/u.test(name))reject('账号名需2–24位中文、字母、数字、下划线或短横线。');return name;}
async function limit(db,key,max,window=900000){
 const now=Date.now();
 await statement(db,'DELETE FROM auth_limits WHERE window_start<?',now-86400000).run();
 await statement(db,'INSERT INTO auth_limits(key,window_start,attempts) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END',key,now,now-window,now-window).run();
 const row=await statement(db,'SELECT attempts FROM auth_limits WHERE key=?',key).first();if(row.attempts>max)reject('尝试次数较多，请稍后再试。',429);
}
export async function resolveSession(db,cookie){
 const raw=cookie?.match(/(?:^|;\s*)forest_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 if(raw){const row=await statement(db,'SELECT uid FROM auth_sessions WHERE token_hash=? AND expires_at>?',await digest(raw),Date.now()).first();if(row)return {uid:row.uid,raw};}
 const uid=cookie?.match(/(?:^|;\s*)forest_id=([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})(?:;|$)/)?.[1];
 // Legacy cookies can migrate anonymous identities, but cannot bypass account authentication.
 if(uid && !await statement(db,'SELECT uid FROM accounts WHERE uid=?',uid).first())return {uid};
 return {uid:crypto.randomUUID()};
}
export async function sessionCookie(db,uid,raw,rotate=false){
 if(rotate&&raw)await statement(db,'DELETE FROM auth_sessions WHERE token_hash=?',await digest(raw)).run();
 if(!raw||rotate){raw=random();await statement(db,'DELETE FROM auth_sessions WHERE expires_at<=?',Date.now()).run();await statement(db,'INSERT INTO auth_sessions(token_hash,uid,expires_at) VALUES (?,?,?)',await digest(raw),uid,Date.now()+30*86400000).run();}
 return `forest_session=${raw}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
}
export async function accountAction(db,body,uid){
 const own=await statement(db,'SELECT username FROM accounts WHERE uid=?',uid).first();
 if(body.action==='account_register'){
  if(own)reject('当前身份已注册账号。');
  const name=username(body.username),pass=password(body.password);await limit(db,'global-register',10,60000);
  const salt=random(),hashed=await derive(pass,salt);
  try{await statement(db,'INSERT INTO accounts(uid,username,salt,password_hash,iterations,created_at) VALUES (?,?,?,?,?,?)',uid,name,salt,hashed,iterations,Date.now()).run();}
  catch(e){if(String(e.message).includes('UNIQUE'))reject('此账号名已被使用，或当前身份已经注册。',409);throw e;}
  await statement(db,'UPDATE device_tokens SET used=1 WHERE uid=?',uid).run();
  return uid;
 }
 if(body.action==='account_login'){
  const name=username(body.username),pass=password(body.password);
  await limit(db,'global-login',40,60000);await limit(db,'login:'+name,10);
  const account=await statement(db,'SELECT * FROM accounts WHERE username=?',name).first();
  const hashed=await derive(pass,account?.salt||'0000000000000000000000000000000000000000000000000000000000000000',account?.iterations||iterations);
  if(!account||!equal(hashed,account.password_hash))reject('账号名或密码不正确。',401);
  if(account.uid!==uid && await statement(db,"SELECT id FROM plantings WHERE uid=? AND status='growing'",uid).first())reject('请先完成当前设备上的专注，再切换账号。',409);
  await statement(db,'DELETE FROM auth_limits WHERE key=?','login:'+name).run();
  return account.uid;
 }
 if(body.action==='account_password'){
  if(!own)reject('请先注册或登录。',401);await limit(db,'password:'+uid,10);
  const account=await statement(db,'SELECT * FROM accounts WHERE uid=?',uid).first();
  const old=password(body.oldPassword),next=password(body.password);
  if(!equal(await derive(old,account.salt,account.iterations),account.password_hash))reject('原密码不正确。',401);
  const salt=random(),hashed=await derive(next,salt);
  await db.batch([statement(db,'UPDATE accounts SET salt=?,password_hash=?,iterations=? WHERE uid=?',salt,hashed,iterations,uid),statement(db,'DELETE FROM auth_sessions WHERE uid=?',uid),statement(db,'UPDATE device_tokens SET used=1 WHERE uid=?',uid),statement(db,'UPDATE iphone_tokens SET revoked=1 WHERE uid=?',uid)]);
  return uid;
 }
 if(body.action==='account_logout')return crypto.randomUUID();
 reject('无效账号操作。');
}
