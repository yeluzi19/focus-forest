import plants, { treeForMinutes } from './plants.js';
import { resolveSession, sessionCookie, accountAction } from './auth.js';
import { weatherRequest } from './weather.js';
const assets = /*ASSETS*/ {};
class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fail = (message, status) => {
  throw new ApiError(message, status);
};
const nameOf = (n) =>
  String(n || "森林旅人")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 12) || "森林旅人";
const uuid = () => crypto.randomUUID();
const token = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
async function hash(s) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const rows = async (statement) => (await statement.all()).results;
async function ensureVisitor(db, uid) {
  const now = Date.now();
  await stmt(
    db,
    "INSERT OR IGNORE INTO visitors (uid,name,last_seen) VALUES (?,?,?)",
    uid,
    "森林旅人",
    now,
  ).run();
  let member = await stmt(
    db,
    "SELECT forest_id FROM forest_members WHERE uid=?",
    uid,
  ).first();
  if (!member) {
    const id = uuid();
    await db.batch([
      stmt(db, "INSERT INTO forests (id,created_at) VALUES (?,?)", id, now),
      stmt(
        db,
        "INSERT OR IGNORE INTO forest_members (uid,forest_id,joined_at) VALUES (?,?,?)",
        uid,
        id,
        now,
      ),
    ]);
    member = await stmt(
      db,
      "SELECT forest_id FROM forest_members WHERE uid=?",
      uid,
    ).first();
  }
  return member.forest_id;
}
async function settle(db) {
  await stmt(
    db,
    "UPDATE plantings SET status='completed',finished_at=ends_at,tree=CASE WHEN mode='stopwatch' THEN ? ELSE tree END WHERE status='growing' AND ends_at<=?",
    treeForMinutes(1440),
    Date.now(),
  ).run();
}
async function importLegacy(db, uid, forestId) {
  const legacy = await rows(
    stmt(
      db,
      "SELECT state FROM rooms WHERE json_extract(state,'$.status') IN ('growing','finished') AND EXISTS (SELECT 1 FROM json_each(json_extract(state,'$.members')) WHERE json_extract(value,'$.uid')=?)",
      uid,
    ),
  );
  for (const row of legacy) {
    const r = JSON.parse(row.state),
      m = r.members.find((x) => x.uid === uid);
    if (!r.endsAt || !m) continue;
    if (
      await stmt(
        db,
        "SELECT id FROM records WHERE id=?",
        r.id + ":" + uid,
      ).first()
    )
      continue;
    const id = await hash(`legacy:${r.id}:${uid}`),
      status = m.failed
        ? "abandoned"
        : r.endsAt <= Date.now()
          ? "completed"
          : "growing";
    await stmt(
      db,
      "INSERT OR IGNORE INTO plantings (id,uid,forest_id,grower,tree,minutes,quick,goal,started_at,ends_at,status,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      id,
      uid,
      forestId,
      nameOf(m.name),
      r.tree,
      r.minutes,
      r.quick ? 1 : 0,
      "旧版专注记录",
      r.endsAt - (r.duration || r.minutes * 60) * 1000,
      r.endsAt,
      status,
      status === "growing" ? null : Math.min(Date.now(), r.endsAt),
    ).run();
  }
}
function treeView(row, uid) {
  return {
    id: row.id,
    tree: row.tree,
    minutes: row.minutes,
    quick: !!row.quick,
    goal: row.goal,
    grower: row.grower,
    isMe: row.uid === uid,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    finishedAt: row.finished_at,
    status: row.status,
    mode: row.mode || 'countdown',
  };
}
async function snapshot(db, uid) {
  const forestId = await ensureVisitor(db, uid);
  await importLegacy(db, uid, forestId);
  await settle(db);
  await stmt(
    db,
    "UPDATE visitors SET last_seen=? WHERE uid=?",
    Date.now(),
    uid,
  ).run();
  const me = await stmt(
    db,
    "SELECT name,preferences FROM visitors WHERE uid=?",
    uid,
  ).first();
  const todayStart = Date.parse(new Date(Date.now()+8*3600000).toISOString().slice(0,10)+'T00:00:00+08:00');
  const personalTotals = await stmt(db, "SELECT count(*) AS trees,coalesce(sum(CASE WHEN quick=0 THEN minutes ELSE 0 END),0) AS minutes,coalesce(sum(CASE WHEN quick=0 AND finished_at>=? THEN minutes ELSE 0 END),0) AS todayMinutes FROM plantings WHERE uid=? AND status='completed'", todayStart, uid).first();
  const members = await rows(
    stmt(
      db,
      "SELECT m.uid,v.name,v.last_seen,v.preferences FROM forest_members m JOIN visitors v ON v.uid=m.uid WHERE forest_id=? ORDER BY m.joined_at,m.uid",
      forestId,
    ),
  );
  const growing = await rows(
    stmt(
      db,
      "SELECT * FROM plantings WHERE forest_id=? AND status='growing'",
      forestId,
    ),
  );
  const trees = await rows(
    stmt(
      db,
      "SELECT * FROM plantings WHERE forest_id=? AND status='completed' ORDER BY finished_at DESC,id DESC LIMIT 200",
      forestId,
    ),
  );
  const records = await rows(
    stmt(
      db,
      "SELECT * FROM plantings WHERE uid=? AND status<>'growing' ORDER BY finished_at DESC,id DESC LIMIT 500",
      uid,
    ),
  );
  const active = await stmt(
    db,
    "SELECT * FROM plantings WHERE uid=? AND status='growing'",
    uid,
  ).first();
  const notes = await rows(
    stmt(
      db,
      "SELECT id,body,created_at,read_at FROM forest_notifications WHERE recipient_uid=? ORDER BY created_at DESC,id DESC LIMIT 30",
      uid,
    ),
  );
  const totals = await stmt(
    db,
    "SELECT count(*) AS trees,coalesce(sum(CASE WHEN quick=0 THEN minutes ELSE 0 END),0) AS minutes FROM plantings WHERE forest_id=? AND status='completed'",
    forestId,
  ).first();
  const legacy = await rows(
    stmt(
      db,
      "SELECT payload FROM records WHERE uid=? ORDER BY ended_at DESC LIMIT 1000",
      uid,
    ),
  );
  return {
    serverNow: Date.now(),
    me: { name: me.name, preferences: JSON.parse(me.preferences), totals: personalTotals, account: (await stmt(db,'SELECT username FROM accounts WHERE uid=?',uid).first())?.username || null, iphoneAutomation: (await stmt(db,'SELECT max(expires_at) AS expiresAt FROM iphone_tokens WHERE uid=? AND revoked=0 AND expires_at>?',uid,Date.now()).first())?.expiresAt || null },
    forest: {
      id: forestId,
      totals,
      members: members.map((m) => ({
        name: m.name,
        isMe: m.uid === uid,
        lastSeen: m.last_seen,
        avatar: JSON.parse(m.preferences).avatar || 'default',
        avatarAnimated: JSON.parse(m.preferences).avatarAnimated !== false,
        active: growing.find((g) => g.uid === m.uid)
          ? treeView(
              growing.find((g) => g.uid === m.uid),
              uid,
            )
          : null,
      })),
      trees: trees.map((t) => treeView(t, uid)),
    },
    active: active ? treeView(active, uid) : null,
    records: records.map((t) => treeView(t, uid)),
    legacyRecords: legacy.map((r) => JSON.parse(r.payload)),
    notifications: notes,
  };
}
async function inviteInfo(db, raw, uid) {
  if (!/^[a-f0-9]{32}$/.test(String(raw || "")))
    fail("请粘贴完整的森林邀请链接或邀请码；旧版6位房间码已停用。");
  const invite = await stmt(
    db,
    "SELECT * FROM forest_invites WHERE token_hash=?",
    await hash(raw),
  ).first();
  if (!invite || invite.revoked || invite.expires_at <= Date.now())
    fail("邀请已失效或已过期，请让伙伴重新生成。", 410);
  const members = await rows(
    stmt(
      db,
      "SELECT m.uid,v.name FROM forest_members m JOIN visitors v ON v.uid=m.uid WHERE m.forest_id=?",
      invite.forest_id,
    ),
  );
  if (!members.some((m) => m.uid === invite.created_by))
    fail("邀请人已离开这片森林，请获取新的邀请。", 410);
  const alreadyJoined = members.some((m) => m.uid === uid);
  if (!alreadyJoined && (invite.used_by || members.length >= 2))
    fail("邀请已使用或这片森林已有两位伙伴。", 409);
  return { invite, members, alreadyJoined };
}
async function action(db, body, uid) {
  const initialForest = await ensureVisitor(db, uid);
  await importLegacy(db, uid, initialForest);
  await settle(db);
  const now = Date.now();
  const member = await stmt(
    db,
    "SELECT forest_id FROM forest_members WHERE uid=?",
    uid,
  ).first();
  const forestId = member.forest_id;
  if (['login','get','stats','create','join','ready','start','giveup','leave'].includes(body.action)) {
    fail('网页已升级为共同森林，请刷新页面后继续。进行中的树和原有足迹已保留。',409);
  }
  if (body.action === "snapshot") return snapshot(db, uid);
  if (body.action === 'avatar_update') {
    const allowed=['default','white-plant','golden-plant','white-run','golden-run','white-winter','golden-winter'];
    if (typeof body.avatar !== 'string' || !allowed.includes(body.avatar) || typeof body.animated !== 'boolean') fail('请选择有效头像和动态设置。');
    await stmt(db,"UPDATE visitors SET preferences=json_set(preferences,'$.avatar',?,'$.avatarAnimated',json(?)) WHERE uid=?",body.avatar,JSON.stringify(body.animated),uid).run();
    return snapshot(db,uid);
  }
  if (body.action === 'preferences_update') {
    const p = body.preferences;
    if (!p || typeof p !== 'object' || Array.isArray(p) ||
        !Number.isInteger(p.minutes) || p.minutes < 1 || p.minutes > 180 ||
        (p.tree !== undefined && !plants.some(plant => plant.id === p.tree)) ||
        !['countdown', 'stopwatch'].includes(p.mode) ||
        !['学习', '运动', '休息', '阅读', '自定义'].includes(p.goalType) ||
        typeof p.customGoal !== 'string' || p.customGoal.length > 120 ||
        typeof p.fontLarge !== 'boolean') fail('请检查时长和专注设置。');
    await stmt(db, "UPDATE visitors SET preferences=json_set(preferences,'$.minutes',?,'$.tree',?,'$.mode',?,'$.goalType',?,'$.customGoal',?,'$.fontLarge',json(?)) WHERE uid=?",
      p.minutes, treeForMinutes(p.minutes), p.mode, p.goalType, p.customGoal, JSON.stringify(p.fontLarge), uid).run();
    return snapshot(db, uid);
  }
  if (body.action === 'forest_week') {
    const week = String(body.week || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(week) || week < '2000-01-01' || week > '2199-12-31') fail('请选择有效的一周。');
    const midnight = Date.parse(week + 'T00:00:00.000Z');
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10) !== week || new Date(midnight).getUTCDay() !== 1) fail('一周需要从周一开始。');
    const start = midnight - 8 * 3600000;
    if (start > now) fail('还不能查看未来的一周。');
    const page = body.page ?? 0;
    if (!Number.isInteger(page) || page < 0 || page > 10000) fail('无效分页。');
    const found = await rows(stmt(db, "SELECT * FROM plantings WHERE forest_id=? AND status IN ('completed','growing') AND started_at>=? AND started_at<? ORDER BY started_at,id LIMIT 301 OFFSET ?", forestId, start, start + 7 * 86400000, page * 300));
    return {week, trees: found.slice(0,300).map(t => treeView(t, uid)), more: found.length > 300, serverNow: now};
  }
  if(body.action==='iphone_token_create'){
    if(!await stmt(db,'SELECT uid FROM accounts WHERE uid=?',uid).first())fail('请先注册或登录账号，再配置iPhone自动化。',401);
    const raw=token(32),expiresAt=now+90*86400000;
    await db.batch([stmt(db,'DELETE FROM iphone_tokens WHERE uid=?',uid),stmt(db,'INSERT INTO iphone_tokens(token_hash,uid,expires_at) VALUES (?,?,?)',await hash(raw),uid,expiresAt)]);
    return {automation:{token:raw,expiresAt},serverNow:now};
  }
  if(body.action==='iphone_token_revoke'){
    await stmt(db,'UPDATE iphone_tokens SET revoked=1 WHERE uid=?',uid).run();return snapshot(db,uid);
  }
  if (body.action === "forest_month") {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.month || "")) || body.month < "2000-01" || body.month > "2199-12") fail("请选择有效月份。");
    const page = body.page ?? 0;
    if (!Number.isInteger(page) || page < 0 || page > 10000) fail("无效分页。");
    const [y, m] = body.month.split("-").map(Number);
    const start = Date.UTC(y, m - 1, 1) - 8 * 3600000;
    const end = Date.UTC(y, m, 1) - 8 * 3600000;
    await settle(db);
    const found = await rows(stmt(db, "SELECT * FROM plantings WHERE forest_id=? AND status IN ('completed','growing') AND started_at>=? AND started_at<? ORDER BY started_at,id LIMIT 301 OFFSET ?", forestId, start, end, page * 300));
    return { month: body.month, trees: found.slice(0, 300).map(t => treeView(t, uid)), more: found.length > 300, serverNow: Date.now() };
  }
  if (body.action === "rename") {
    const name = nameOf(body.name);
    await stmt(db, "UPDATE visitors SET name=? WHERE uid=?", name, uid).run();
    return snapshot(db, uid);
  }
  if (body.action === "invite_preview") {
    const i = await inviteInfo(db, body.token, uid);
    return {
      invitation: {
        names: i.members.map((m) => m.name),
        alreadyJoined: i.alreadyJoined,
        expiresAt: i.invite.expires_at,
      },
      serverNow: now,
    };
  }
  if (body.action === "invite_create") {
    const count = await stmt(
      db,
      "SELECT count(*) AS n FROM forest_members WHERE forest_id=?",
      forestId,
    ).first();
    if (count.n >= 2) fail("伙伴已经在森林里了。");
    const recent = await stmt(
      db,
      "SELECT count(*) AS n FROM forest_invites WHERE created_by=? AND created_at>?",
      uid,
      now - 60000,
    ).first();
    if (recent.n >= 5) fail("邀请生成得有点频繁，请一分钟后再试。", 429);
    const raw = token(16);
    await db.batch([
      stmt(
        db,
        "UPDATE forest_invites SET revoked=1 WHERE created_by=? AND used_by IS NULL",
        uid,
      ),
      stmt(
        db,
        "INSERT INTO forest_invites (token_hash,forest_id,created_by,created_at,expires_at) VALUES (?,?,?,?,?)",
        await hash(raw),
        forestId,
        uid,
        now,
        now + 86400000,
      ),
    ]);
    return {
      invitation: { token: raw, expiresAt: now + 86400000 },
      serverNow: now,
    };
  }
  if (body.action === "invite_revoke") {
    await stmt(
      db,
      "UPDATE forest_invites SET revoked=1 WHERE created_by=? AND used_by IS NULL",
      uid,
    ).run();
    return snapshot(db, uid);
  }
  if (body.action === "invite_accept") {
    const info = await inviteInfo(db, body.token, uid);
    if (info.alreadyJoined) return snapshot(db, uid);
    if (body.confirmSharing !== true)
      fail("请先确认共享种树状态、专注目标和森林记录。");
    const active = await stmt(
      db,
      "SELECT id FROM plantings WHERE uid=? AND status='growing'",
      uid,
    ).first();
    if (active) fail("请先完成或结束当前种树，再加入伙伴。");
    const count = await stmt(
      db,
      "SELECT count(*) AS n FROM forest_members WHERE forest_id=?",
      forestId,
    ).first();
    if (count.n > 1) fail("你已有伙伴，请先解除当前森林连接。");
    const nonce = uuid(),
      dest = info.invite.forest_id,
      hashed = await hash(body.token);
    const result = await db.batch([
      stmt(
        db,
        "UPDATE forest_invites SET used_by=?,accept_nonce=? WHERE token_hash=? AND used_by IS NULL AND revoked=0 AND expires_at>? AND (SELECT count(*) FROM forest_members WHERE forest_id=forest_invites.forest_id)<2 AND (SELECT count(*) FROM forest_members WHERE forest_id=?)=1 AND NOT EXISTS (SELECT 1 FROM plantings WHERE uid=? AND status='growing') AND EXISTS (SELECT 1 FROM forest_members WHERE uid=forest_invites.created_by AND forest_id=forest_invites.forest_id)",
        uid,
        nonce,
        hashed,
        now,
        forestId,
        uid,
      ),
      stmt(
        db,
        "UPDATE forest_members SET forest_id=?,joined_at=? WHERE uid=? AND EXISTS (SELECT 1 FROM forest_invites WHERE token_hash=? AND accept_nonce=?)",
        dest,
        now,
        uid,
        hashed,
        nonce,
      ),
      stmt(
        db,
        "UPDATE plantings SET forest_id=? WHERE uid=? AND forest_id=? AND EXISTS (SELECT 1 FROM forest_invites WHERE token_hash=? AND accept_nonce=?)",
        dest,
        uid,
        forestId,
        hashed,
        nonce,
      ),
      stmt(
        db,
        "INSERT INTO forest_notifications (id,recipient_uid,body,created_at) SELECT ?,uid,?,? FROM forest_members WHERE forest_id=? AND uid<>? AND EXISTS (SELECT 1 FROM forest_invites WHERE token_hash=? AND accept_nonce=?)",
        uuid(),
        "伙伴已加入森林。现在各自开始种树，就能看到彼此的状态。",
        now,
        dest,
        uid,
        hashed,
        nonce,
      ),
    ]);
    if (!result[0].meta.changes) fail("邀请状态已变化，请重新打开邀请。", 409);
    return snapshot(db, uid);
  }
  if (body.action === "plant") {
    const mode=body.mode ?? 'countdown';
    if(!['countdown','stopwatch'].includes(mode))fail('请选择有效计时方式。');
    if (
      !Number.isInteger(body.minutes) ||
      body.minutes < 1 ||
      body.minutes > 180
    )
      fail("请选择1–180分钟整数时长。");
    if (body.tree !== undefined && !plants.some(plant => plant.id === body.tree)) fail("树种参数无效。");
    const goal = String(body.goal || "").trim();
    if (goal.length > 120) fail("专注目标最多120字。");
    const visitor = await stmt(
        db,
        "SELECT name FROM visitors WHERE uid=?",
        uid,
      ).first(),
      quick = mode === 'countdown' && body.quick === true;
    const minutes=mode === 'stopwatch' ? 1440 : body.minutes;
    const countdownTree = treeForMinutes(body.minutes);
    const plantingTree = quick || mode === 'stopwatch' ? treeForMinutes(0) : countdownTree;
    const plantingId = uuid();
    const result = await db.batch([
      stmt(
        db,
        "INSERT OR IGNORE INTO plantings (id,uid,forest_id,grower,tree,minutes,quick,goal,started_at,ends_at,status,mode) SELECT ?,uid,forest_id,?,?,?,?,?,?,?,'growing',? FROM forest_members WHERE uid=?",
        plantingId,
        visitor.name,
        plantingTree,
        minutes,
        quick ? 1 : 0,
        goal,
        now,
        now + (quick ? 10 : minutes * 60) * 1000,
        mode,
        uid,
      ),
      stmt(
        db,
        "INSERT INTO forest_notifications (id,recipient_uid,body,created_at) SELECT ?,m.uid,?,? FROM forest_members m WHERE m.forest_id=(SELECT forest_id FROM forest_members WHERE uid=?) AND m.uid<>? AND EXISTS (SELECT 1 FROM plantings WHERE id=?)",
        `start:${plantingId}`,
        `${visitor.name} 开始种树了，一起慢慢来。`,
        now,
        uid,
        uid,
        plantingId,
      ),
      stmt(
        db,
        "UPDATE visitors SET preferences=json_set(preferences,'$.minutes',?,'$.tree',?,'$.mode',?) WHERE uid=? AND EXISTS(SELECT 1 FROM plantings WHERE id=?)",
        body.minutes,
        countdownTree,
        mode,
        uid,
        plantingId,
      ),
    ]);
    const s = await snapshot(db, uid);
    return {
      ...s,
      ...(!result[0].meta.changes
        ? { notice: "已恢复你正在生长的树；同一身份不会重复开始。" }
        : {}),
    };
  }
  if (body.action === "abandon") {
    const id = String(body.id || "");
    const current = await stmt(
      db,
      "SELECT * FROM plantings WHERE id=? AND uid=?",
      id,
      uid,
    ).first();
    if (!current) fail("没有找到你的这棵树。", 403);
    const results = await db.batch([
      stmt(
        db,
        "UPDATE plantings SET status='abandoned',finished_at=? WHERE id=? AND uid=? AND status='growing'",
        now,
        id,
        uid,
      ),
      stmt(
        db,
        "INSERT INTO forest_notifications (id,recipient_uid,body,created_at) SELECT ?,uid,?,? FROM forest_members WHERE forest_id=? AND uid<>? AND EXISTS (SELECT 1 FROM plantings WHERE id=? AND status='abandoned' AND finished_at=?) AND NOT EXISTS (SELECT 1 FROM forest_notifications WHERE id=?)",
        `exit:${id}`,
        `${current.grower} 提前结束了种树，你的树会继续生长。`,
        now,
        current.forest_id,
        uid,
        id,
        now,
        `exit:${id}`,
      ),
    ]);
    return snapshot(db, uid);
  }
  if(body.action === 'finish_stopwatch') {
    const current=await stmt(db,'SELECT * FROM plantings WHERE id=? AND uid=?',String(body.id||''),uid).first();
    if(!current)fail('没有找到你的植物。',403);
    if(current.mode!=='stopwatch')fail('倒计时需要到达截止时间才能收获。');
    const end=Math.min(now,current.ends_at),minutes=Math.max(0,Math.floor((end-current.started_at)/60000));
    await db.batch([
      stmt(db,"UPDATE plantings SET status='completed',finished_at=?,ends_at=?,minutes=?,tree=? WHERE id=? AND uid=? AND status='growing'",end,end,minutes,treeForMinutes(minutes),current.id,uid),
      stmt(db,"INSERT OR IGNORE INTO forest_notifications(id,recipient_uid,body,created_at) SELECT ?,uid,?,? FROM forest_members WHERE forest_id=? AND uid<>? AND EXISTS(SELECT 1 FROM plantings WHERE id=? AND status='completed')",'finish:'+current.id,current.grower+' 完成了正计时专注，森林又长大了一点。',now,current.forest_id,uid,current.id)
    ]);
    return snapshot(db,uid);
  }
  if (body.action === "notifications_read") {
    await stmt(
      db,
      "UPDATE forest_notifications SET read_at=? WHERE recipient_uid=? AND read_at IS NULL",
      now,
      uid,
    ).run();
    return snapshot(db, uid);
  }
  if (body.action === "leave_forest") {
    if (body.confirm !== true) fail("请确认解除伙伴连接。");
    if (
      await stmt(
        db,
        "SELECT id FROM plantings WHERE uid=? AND status='growing'",
        uid,
      ).first()
    )
      fail("请先完成或结束当前种树。");
    const id = uuid();
    const result = await db.batch([
      stmt(db, "INSERT INTO forests (id,created_at) VALUES (?,?)", id, now),
      stmt(
        db,
        "UPDATE forest_members SET forest_id=?,joined_at=? WHERE uid=? AND NOT EXISTS(SELECT 1 FROM plantings WHERE uid=? AND status='growing')",
        id,
        now,
        uid,
        uid,
      ),
      stmt(db, "UPDATE forest_invites SET revoked=1 WHERE created_by=?", uid),
    ]);
    if (!result[1].meta.changes)
      fail("你刚刚开始了种树，请先结束后再解除连接。", 409);
    return snapshot(db, uid);
  }
  if (body.action === "device_create") {
    if(await stmt(db,'SELECT uid FROM accounts WHERE uid=?',uid).first())fail('请在另一台设备使用账号密码登录。');
    const raw = token(32);
    await db.batch([
      stmt(db, "UPDATE device_tokens SET used=1 WHERE uid=?", uid),
      stmt(
        db,
        "INSERT INTO device_tokens (token_hash,uid,expires_at) VALUES (?,?,?)",
        await hash(raw),
        uid,
        now + 600000,
      ),
    ]);
    return { device: { token: raw, expiresAt: now + 600000 }, serverNow: now };
  }
  fail("不支持的操作。");
}
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/weather' || url.pathname === '/api/weather/cities') {
      if (request.method !== 'GET') return new Response('Method not allowed', {status: 405, headers});
      return weatherRequest(url, headers);
    }
    if(url.pathname==='/iphone-focus'){
      if(request.method!=='GET')return new Response('Method not allowed',{status:405,headers});
      const key=url.searchParams.get('key')||'';
      const plain={...headers,'Content-Type':'text/plain; charset=utf-8'};
      if(!/^[a-f0-9]{64}$/.test(key))return new Response('invalid',{status:401,headers:plain});
      const row=await stmt(env.DB,'SELECT uid FROM iphone_tokens WHERE token_hash=? AND revoked=0 AND expires_at>?',await hash(key),Date.now()).first();
      if(!row)return new Response('invalid',{status:401,headers:plain});
      await settle(env.DB);
      const active=await stmt(env.DB,"SELECT id FROM plantings WHERE uid=? AND status='growing'",row.uid).first();
      return new Response(active?'1':'0',{headers:plain});
    }
    if (url.pathname === "/api") {
      if (request.method !== "POST")
        return new Response("Method not allowed", { status: 405 });
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin)
        return new Response("Forbidden", { status: 403 });
      if (!request.headers.get("Content-Type")?.includes("application/json"))
        return new Response("JSON required", { status: 415 });
      let uid=uuid(), raw;
      try {
        const identity=await resolveSession(env.DB,request.headers.get('Cookie'));
        uid=identity.uid;raw=identity.raw;
        const text = await request.text();
        if (text.length > 8192) fail("请求过长。", 413);
        const body = JSON.parse(text);
        if (!body || Array.isArray(body) || typeof body !== "object")
          fail("请求格式无效。");
        let data;
        if (['account_register','account_login','account_logout','account_password'].includes(body.action)) {
          await ensureVisitor(env.DB,uid);
          uid=await accountAction(env.DB,body,uid);
          data=await snapshot(env.DB,uid);
        } else if (body.action === "device_restore") {
          if (!/^[a-f0-9]{64}$/.test(String(body.token || "")))
            fail("请输入完整的设备同步码。");
          const t = await stmt(
            env.DB,
            "UPDATE device_tokens SET used=1 WHERE token_hash=? AND used=0 AND expires_at>? RETURNING uid",
            await hash(body.token),
            Date.now(),
          ).first();
          if (!t) fail("同步码已过期或已使用，请在原设备重新生成。", 410);
          if(await stmt(env.DB,'SELECT uid FROM accounts WHERE uid=?',t.uid).first())fail('此身份已设置账号，请使用账号密码登录。');
          uid = t.uid;
          data = await snapshot(env.DB, uid);
        } else data = await action(env.DB, body, uid);
        const rotate=body.action.startsWith('account_')||body.action==='device_restore';
        // Ordinary poll responses must not overwrite a freshly rotated login cookie.
        const cookie=!raw||rotate ? await sessionCookie(env.DB,uid,raw,rotate) : null;
        return new Response(JSON.stringify({ ok: true, ...data }), {
          headers: { ...headers, ...(cookie ? {"Set-Cookie":cookie} : {}) },
        });
      } catch (error) {
        if (!(error instanceof ApiError) && !error.authError) console.error(
          "forest-api",
          env.FOREST_TEST ? error.message : "internal error",
        );
        return new Response(
          JSON.stringify({
            ok: false,
            error:
              error instanceof ApiError || error.authError
                ? error.message
                : error.message?.includes("FOREST_FULL")
                  ? "森林已有两位伙伴，请重新获取邀请。"
                  : "连接暂时中断，请重试同步。",
          }),
          {
            status: error instanceof ApiError || error.authError ? error.status : 500,
            headers,
          },
        );
      }
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname,
      asset = assets[path];
    if (!asset) return new Response("Not found", { status: 404 });
    const body = asset.base64
      ? Uint8Array.from(atob(asset.body), (c) => c.charCodeAt(0))
      : asset.body;
    return new Response(body, {
      headers: {
        "Content-Type": asset.type,
        "Cache-Control": ["/index.html", "/app.js", "/plants.js", "/style.css"].includes(path)
          ? "no-cache"
          : "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; frame-ancestors 'self' https://*.chatgpt.com https://chatgpt.com",
      },
    });
  },
};
