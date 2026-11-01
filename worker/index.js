const assets = /*ASSETS*/ {};
const json = (data, cookie) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(cookie ? {'Set-Cookie': cookie} : {}) } });
const nameOf = n => String(n || '森林旅人').trim().slice(0, 12) || '森林旅人';
const fail = message => { throw new Error(message); };
const viewRoom = (r, uid) => ({ ...r, owner: undefined, members:r.members.map(m=>({ name:m.name, ready:m.ready, failed:m.failed, isMe:m.uid===uid, isOwner:m.uid===r.owner })), isOwner:r.owner===uid, failed:!!r.members.find(m=>m.uid===uid)?.failed });
async function settle(db, room) {
  if(room.status !== 'finished') return;
  await db.batch(room.members.map(m=>db.prepare('INSERT OR IGNORE INTO records (id,uid,ended_at,payload) VALUES (?,?,?,?)').bind(room.id+':'+m.uid,m.uid,room.endsAt,JSON.stringify({id:room.id,tree:room.tree,minutes:room.quick?0:room.minutes,success:!m.failed,teamSize:room.members.length,date:room.endsAt,quick:room.quick,companions:room.members.filter(p=>p.uid!==m.uid).map(p=>p.name)}))));
}
async function action(db, body, uid) {
  const now=Date.now(), {action}=body;
  if(action==='login')return {serverNow:now};
  if(action==='stats') {
    // A disconnected member still receives completion when revisiting their forest.
    const active=await db.prepare("SELECT state,version,code FROM rooms WHERE expires_at > ? AND (json_extract(state,'$.status')='growing' OR json_extract(state,'$.status')='finished') AND EXISTS (SELECT 1 FROM json_each(json_extract(state,'$.members')) WHERE json_extract(value,'$.uid')=?)").bind(now-86400000,uid).all();
    for(const row of active.results){let r=JSON.parse(row.state);if(r.status==='growing'&&now>=r.endsAt){await db.prepare('UPDATE rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify({...r,status:'finished'}),row.code,row.version).run();const latest=await db.prepare('SELECT state FROM rooms WHERE code=?').bind(row.code).first();r=JSON.parse(latest.state);}await settle(db,r);}
    const all=await db.prepare('SELECT payload FROM records WHERE uid=? ORDER BY ended_at DESC LIMIT 1000').bind(uid).all();
    return {records:all.results.map(r=>JSON.parse(r.payload)),serverNow:now};
  }
  if(action==='create') {
    if(![15,25,45,60].includes(+body.minutes)||!['oak','pine','sakura'].includes(body.tree))fail('请选择有效的时间和树种');
    const active=await db.prepare("SELECT state FROM rooms WHERE expires_at>? AND json_extract(state,'$.status') IN ('waiting','growing') AND EXISTS (SELECT 1 FROM json_each(json_extract(state,'$.members')) WHERE json_extract(value,'$.uid')=?) LIMIT 1").bind(now,uid).first();
    if(active){const r=JSON.parse(active.state);if(r.status==='waiting'||r.endsAt>now)return {room:viewRoom(r,uid),serverNow:now};}
    for(let i=0;i<8;i++) {
      const code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
      const r={id:crypto.randomUUID(),code,mode:body.mode==='solo'?'solo':'team',tree:body.tree,minutes:+body.minutes,status:'waiting',owner:uid,quick:!!body.quick,createdAt:now,members:[{uid,name:nameOf(body.name),ready:true,failed:false}]};
      const result=await db.prepare('INSERT OR IGNORE INTO rooms (code,state,version,expires_at) VALUES (?,?,0,?)').bind(code,JSON.stringify(r),now+86400000).run();
      if(result.meta.changes)return {room:viewRoom(r,uid),serverNow:now};
    }
    fail('房间暂时繁忙，请重试');
  }
  const code=String(body.code||'');if(!/^\d{6}$/.test(code))fail('请输入 6 位房间码');
  if(!['get','join','ready','start','giveup','leave'].includes(action))fail('不支持的操作');
  for(let attempt=0;attempt<8;attempt++) {
    const row=await db.prepare('SELECT state,version,expires_at FROM rooms WHERE code=?').bind(code).first();
    if(!row)fail('房间不存在，请检查房间码');
    const r=JSON.parse(row.state);let member=r.members.find(m=>m.uid===uid);
    if(!member&&action!=='join')fail('请先加入房间');
    let changed=false;
    if(r.status==='waiting'&&row.expires_at<now)fail('房间已过期，请重新创建');
    if(action==='join'&&!member){
      if(r.mode!=='team'||r.status!=='waiting')fail('专注已开始或房间已关闭，下次再一起种树吧');
      if(r.members.length>=4)fail('房间已满，最多 4 人');
      const other=await db.prepare("SELECT code FROM rooms WHERE code!=? AND expires_at>? AND json_extract(state,'$.status') IN ('waiting','growing') AND EXISTS (SELECT 1 FROM json_each(json_extract(state,'$.members')) WHERE json_extract(value,'$.uid')=?) LIMIT 1").bind(code,now,uid).first();
      if(other)fail('你还有一个房间，请先回到原房间完成或离开');
      member={uid,name:nameOf(body.name),ready:false,failed:false};r.members.push(member);changed=true;
    }
    if(r.status==='growing'&&now>=r.endsAt){r.status='finished';changed=true;}
    if(action==='ready'){if(r.status!=='waiting')fail('本轮专注已开始');member.ready=!member.ready;changed=true;}
    if(action==='start'){
      if(uid!==r.owner)fail('只有房主可以开始');
      if(r.status==='waiting'){
        if(r.mode==='team'&&r.members.length<2)fail('再邀请一位伙伴就可以开始了');
        if(r.members.some(m=>!m.ready))fail('还有伙伴没准备好');
        r.status='growing';r.duration=r.quick?10:r.minutes*60;r.endsAt=now+r.duration*1000;changed=true;
      }
    }
    if(action==='giveup'&&r.status==='growing'){member.failed=true;changed=true;}
    if(action==='leave'){
      if(r.status==='growing')fail('请先等待本轮结束');
      if(r.status==='waiting'){r.members=r.members.filter(m=>m.uid!==uid);r.owner=r.members[0]?.uid||'';if(!r.members.length)r.status='closed';changed=true;}
    }
    if(changed){const result=await db.prepare('UPDATE rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify(r),code,row.version).run();if(!result.meta.changes)continue;}
    await settle(db,r);
    return {room:viewRoom(r,uid),serverNow:Date.now()};
  }
  fail('伙伴正在更新房间，请再试一次');
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname==='/api'){
      if(request.method!=='POST')return new Response('Method not allowed',{status:405});
      const origin=request.headers.get('Origin');
      if(origin&&origin!==url.origin)return new Response('Forbidden',{status:403});
      if(!request.headers.get('Content-Type')?.includes('application/json'))return new Response('JSON required',{status:415});
      if(Number(request.headers.get('Content-Length')||0)>4096)return new Response('Too large',{status:413});
      const existing=request.headers.get('Cookie')?.match(/(?:^|;\s*)forest_id=([a-f0-9-]{36})(?:;|$)/)?.[1];
      const uid=existing||crypto.randomUUID();
      const cookie=`forest_id=${uid}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;
      try{const text=await request.text();if(text.length>4096)fail('请求过长');const data=await action(env.DB,JSON.parse(text),uid);return json({ok:true,...data},cookie);}
      catch(error){console.error('forest api',error.message);return json({ok:false,error:/[\u4e00-\u9fff]/.test(error.message)?error.message:'连接暂时中断，请稍后重试'},cookie);}
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    const asset=assets[path];
    if(!asset)return new Response('Not found',{status:404});
    const body=asset.base64?Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)):asset.body;
    return new Response(body,{headers:{'Content-Type':asset.type,'Cache-Control':path==='/index.html'?'no-cache':'public, max-age=3600','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; frame-ancestors 'self' https://*.chatgpt.com https://chatgpt.com"}});
  }
};
