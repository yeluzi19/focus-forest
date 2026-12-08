import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import plants, { treeForMinutes } from "../worker/plants.js";
const sqlite = new DatabaseSync(":memory:");
sqlite.exec("PRAGMA foreign_keys=ON");
for (const file of (await readdir("drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort())
  sqlite.exec(await readFile("drizzle/" + file, "utf8"));
const db = {
  prepare(sql) {
    return {
      bind(...args) {
        return {
          async all() {
            return { results: sqlite.prepare(sql).all(...args) };
          },
          async first() {
            return sqlite.prepare(sql).get(...args) || null;
          },
          async run() {
            return this._run();
          },
          _run() {
            return {
              meta: {
                changes: Number(sqlite.prepare(sql).run(...args).changes),
              },
            };
          },
        };
      },
    };
  },
  async batch(statements) {
    sqlite.exec("BEGIN");
    try {
      const result = statements.map((s) => s._run());
      sqlite.exec("COMMIT");
      return result;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  },
};
const jars = {};
let now = Date.now();
const realNow = Date.now;
Date.now = () => now;
async function call(who, action, payload = {}, extra = {}) {
  const res = await worker.fetch(
    new Request("https://forest.test/api", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://forest.test",
        Cookie: jars[who] || "",
        ...extra,
      },
      body: JSON.stringify({ action, ...payload }),
    }),
    { DB: db, FOREST_TEST: true },
  );
  const cookie = res.headers.get("Set-Cookie");
  if (cookie) jars[who] = cookie.split(";")[0];
  const data = await res.json();
  return data;
}
let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${passed}: ${name}`);
}
try {
  let invitation, A, B;
  await check(
    "separate browser identities create separate private forests",
    async () => {
      A = await call("A", "snapshot");
      B = await call("B", "snapshot");
      assert(A.ok && B.ok);
      assert.notEqual(A.forest.id, B.forest.id);
      assert.equal(A.forest.members.length, 1);
    },
  );
  await check(
    "invitation preview does not auto-join; confirmation is mandatory",
    async () => {
      await call("A", "rename", { name: "小林" });
      invitation = (await call("A", "invite_create")).invitation.token;
      assert.equal(invitation.length, 32);
      const p = await call("B", "invite_preview", { token: invitation });
      assert.deepEqual(p.invitation.names, ["小林"]);
      assert.notEqual((await call("B", "snapshot")).forest.id, A.forest.id);
      assert.equal(
        (await call("B", "invite_accept", { token: invitation })).ok,
        false,
      );
    },
  );
  await check(
    "explicit acceptance joins the same forest and is idempotent",
    async () => {
      B = await call("B", "invite_accept", {
        token: invitation,
        confirmSharing: true,
      });
      A = await call("A", "snapshot");
      assert(B.ok);
      assert.equal(A.forest.id, B.forest.id);
      assert.equal(B.forest.members.length, 2);
      assert(
        (
          await call("B", "invite_accept", {
            token: invitation,
            confirmSharing: true,
          })
        ).ok,
      );
      assert.equal(
        (
          await call("C", "invite_accept", {
            token: invitation,
            confirmSharing: true,
          })
        ).ok,
        false,
      );
    },
  );
  let aTree, bTree;
  await check(
    "both members start immediately with independent goals and deadlines",
    async () => {
      A = await call("A", "plant", {
        tree: "oak",
        minutes: 25,
        quick: true,
        goal: "读完一章",
      });
      aTree = A.active;
      now += 2000;
      B = await call("B", "plant", { tree: "pine", minutes: 15, goal: "写作" });
      bTree = B.active;
      assert(A.ok && B.ok);
      assert.equal(aTree.tree, "daisy");
      assert.equal(bTree.tree, "lavender");
      assert.notEqual(aTree.endsAt, bTree.endsAt);
      assert.equal(
        B.forest.members.find((m) => !m.isMe).active.goal,
        "读完一章",
      );
      assert.equal(B.forest.members.filter((m) => m.active).length, 2);
    },
  );
  await check(
    "same identity cannot start twice and duplicate starts do not duplicate notices",
    async () => {
      const before = (await call("B", "snapshot")).notifications.length;
      const again = await call("A", "plant", { tree: "sakura", minutes: 60 });
      assert.equal(again.active.id, aTree.id);
      assert.equal((await call("B", "snapshot")).notifications.length, before);
    },
  );
  await check(
    "outsiders cannot read another forest or stop another person’s tree",
    async () => {
      const other = await call("C", "snapshot", {
        forestId: A.forest.id,
        uid: jars.A,
      });
      assert.notEqual(other.forest.id, A.forest.id);
      assert.equal(other.forest.trees.length, 0);
      assert.equal((await call("C", "abandon", { id: aTree.id })).ok, false);
      assert.equal((await call("B", "abandon", { id: aTree.id })).ok, false);
      assert(!JSON.stringify(B).includes(jars.A.split("=")[1]));
    },
  );
  await check(
    "deadline completion is server-controlled and settles only the due tree once",
    async () => {
      now = aTree.endsAt + 50;
      A = await call("A", "snapshot");
      assert.equal(A.active, null);
      assert.equal(A.forest.trees.length, 1);
      assert.equal(A.forest.members.find((m) => !m.isMe).active.id, bTree.id);
      await call("A", "snapshot");
      assert.equal((await call("B", "snapshot")).forest.trees.length, 1);
      assert.equal(A.forest.totals.minutes, 0);
    },
  );
  await check(
    "early exit is independent, persisted and idempotent",
    async () => {
      await call("A", "plant", { tree: "sakura", minutes: 45 });
      await call("B", "abandon", { id: bTree.id });
      await call("B", "abandon", { id: bTree.id });
      A = await call("A", "snapshot");
      assert(A.active);
      assert.equal(
        A.notifications.filter((n) => n.body.includes("提前结束")).length,
        1,
      );
      B = await call("B", "snapshot");
      assert.equal(B.active, null);
      assert.equal(B.records[0].status, "abandoned");
    },
  );
  await check(
    "cross-device code restores the same identity and cannot be replayed",
    async () => {
      const key = (await call("A", "device_create")).device.token;
      const laptop = await call("laptop", "device_restore", { token: key });
      assert(laptop.ok);
      assert.equal(laptop.active.id, A.active.id);
      assert.equal(laptop.forest.id, A.forest.id);
      assert.equal(
        (await call("thief", "device_restore", { token: key })).ok,
        false,
      );
      const duplicate = await call("laptop", "plant", {
        tree: "pine",
        minutes: 60,
      });
      assert.equal(duplicate.active.id, A.active.id);
    },
  );
  await check(
    "device tokens expire and forest invitations can be revoked",
    async () => {
      const key = (await call("C", "device_create")).device.token;
      const raw = (await call("C", "invite_create")).invitation.token;
      await call("C", "invite_revoke");
      assert.equal(
        (await call("D", "invite_preview", { token: raw })).ok,
        false,
      );
      now += 600001;
      assert.equal(
        (await call("D", "device_restore", { token: key })).ok,
        false,
      );
    },
  );
  await check(
    "accepting a forest invite while growing is rejected",
    async () => {
      const i = (await call("C", "invite_create")).invitation.token;
      assert.equal(
        (await call("A", "invite_accept", { token: i, confirmSharing: true }))
          .ok,
        false,
      );
    },
  );
  await check(
    "two concurrent invite accepts cannot exceed two forest members",
    async () => {
      const i = (await call("C", "invite_create")).invitation.token;
      const results = await Promise.all([
        call("D", "invite_accept", { token: i, confirmSharing: true }),
        call("E", "invite_accept", { token: i, confirmSharing: true }),
      ]);
      assert.equal(results.filter((r) => r.ok).length, 1);
      assert.equal((await call("C", "snapshot")).forest.members.length, 2);
    },
  );
  await check(
    "invalid duration, tree and oversized goals are rejected",
    async () => {
      for (const input of [
        { minutes: 0, tree: "oak" },
        { minutes: 181, tree: "pine" },
        { minutes: 1.5, tree: "pine" },
        { minutes: 15, tree: "bad" },
        { minutes: 15, tree: "oak", goal: "字".repeat(121) },
      ])
        assert.equal((await call("F", "plant", input)).ok, false);
    },
  );
  await check(
    "refreshing after devices close finalizes the right trees without losing completed records",
    async () => {
      now = A.active.endsAt + 20;
      A = await call("A", "snapshot");
      assert.equal(A.active, null);
      assert.equal(A.forest.trees.length, 2);
      assert.equal(A.forest.totals.minutes, 45);
      assert.equal((await call("laptop", "snapshot")).forest.trees.length, 2);
    },
  );
  await check(
    "disconnecting creates an independent forest and keeps personal history",
    async () => {
      const old = A.forest.id;
      B = await call("B", "leave_forest", { confirm: true });
      assert(B.ok);
      assert.notEqual(B.forest.id, old);
      assert(B.records.some((r) => r.id === bTree.id));
      assert.equal((await call("A", "snapshot")).forest.members.length, 1);
    },
  );
  await check(
    "unsettled trees from the old room model are preserved without exposing identity credentials",
    async () => {
      await call("old", "snapshot");
      const oldSnapshot=await call('old','snapshot');
      const uid = sqlite.prepare('SELECT uid FROM forest_members WHERE forest_id=?').get(oldSnapshot.forest.id).uid,
        id = crypto.randomUUID();
      sqlite
        .prepare(
          "INSERT INTO rooms(code,state,version,expires_at) VALUES (?,?,0,?)",
        )
        .run(
          "765432",
          JSON.stringify({
            id,
            status: "growing",
            tree: "oak",
            minutes: 15,
            quick: false,
            duration: 900,
            endsAt: now + 900000,
            members: [{ uid, name: "旧伙伴", failed: false }],
          }),
          now + 86400000,
        );
      const s = await call("old", "snapshot");
      assert(s.active);
      assert.equal(s.active.endsAt, now + 900000);
      assert(!JSON.stringify(s).includes(uid));
      assert.equal(
        (await call("old", "plant", { tree: "pine", minutes: 25 })).active.id,
        s.active.id,
      );
    },
  );
  await check(
    "HTTP method and same-origin protections reject unwanted writes",
    async () => {
      const get = await worker.fetch(new Request("https://forest.test/api"), {
        DB: db,
        FOREST_TEST: true,
      });
      assert.equal(get.status, 405);
      const post = await worker.fetch(
        new Request("https://forest.test/api", {
          method: "POST",
          headers: {
            Origin: "https://elsewhere.test",
            "Content-Type": "application/json",
          },
          body: "{}",
        }),
        { DB: db, FOREST_TEST: true },
      );
      assert.equal(post.status, 403);
      const html = await readFile("web/index.html", "utf8");
      assert(!html.includes('data-mode="solo"'));
      assert(!html.includes("一起开始专注"));
    },
  );
  await check('cached room clients receive an upgrade instruction and new pages bypass old asset caches', async()=>{
    const response=await call('old','get',{code:'765432'});
    assert.equal(response.ok,false);assert(response.error.includes('刷新'));
    assert((await call('old','snapshot')).active);
    const html=await readFile('web/index.html','utf8');
    const scripts=[...html.matchAll(/src="(\/ui\/assets\/[^" ]+\.js)"/g)].map(m=>m[1]);
    const styles=[...html.matchAll(/href="(\/ui\/assets\/[^" ]+\.css)"/g)].map(m=>m[1]);
    assert.equal(scripts.length,1);assert.equal(styles.length,1);
    for(const file of [...scripts,...styles])assert((await readFile('web'+file)).length>100);
    assert(!html.includes('src="/app.js'));
  });
  await check('countdown duration determines all 12 plants and persists through harvest', async () => {
    const ranges = [
      [1, 14, 'daisy'],
      [15, 19, 'lavender'],
      [20, 24, 'sunflower'],
      [25, 29, 'pine'],
      [30, 34, 'hydrangea'],
      [35, 39, 'birch'],
      [40, 44, 'sakura'],
      [45, 49, 'maple'],
      [50, 54, 'crabapple'],
      [55, 59, 'osmanthus'],
      [60, 89, 'ginkgo'],
      [90, 180, 'oak'],
    ];
    for (const [minutes, lastMinute, tree] of ranges) {
      assert.equal(treeForMinutes(lastMinute), tree);
      const who = 'collection-' + tree;
      const planted = await call(who, 'plant', { minutes, goal: '植物图鉴验收' });
      assert(planted.ok, planted.error);
      assert.equal(planted.active.tree, tree);
      now += minutes * 60000;
      const done = await call(who, 'snapshot');
      assert.equal(done.active, null);
      assert.equal(done.records[0].tree, tree);
      assert.equal(done.records[0].status, 'completed');
      assert.equal(done.me.preferences.tree, tree);
    }
    const invalid = await call('collection-oak', 'plant', { tree: '../other', minutes: 25 });
    assert.equal(invalid.ok, false);
  });
  await check('monthly forest uses China-time start date, complete pagination and forest access control', async () => {
    const s=await call('monthly','snapshot');
    const uid=sqlite.prepare('SELECT uid FROM forest_members WHERE forest_id=?').get(s.forest.id).uid;
    const insert=sqlite.prepare("INSERT INTO plantings (id,uid,forest_id,grower,tree,minutes,quick,goal,started_at,ends_at,status,finished_at) VALUES (?,?,?,?,?,25,0,'跨月故事',?,?,'completed',?)");
    const boundary=Date.parse('2026-02-01T00:00:00+08:00');
    for(let i=0;i<305;i++)insert.run('monthly-'+i,uid,s.forest.id,'月度旅人','ginkgo',boundary+i*1000,boundary+1500000,boundary+1500000);
    insert.run('monthly-jan',uid,s.forest.id,'月度旅人','oak',boundary-1000,boundary+1500000,boundary+1500000);
    const p0=await call('monthly','forest_month',{month:'2026-02'}),p1=await call('monthly','forest_month',{month:'2026-02',page:1});
    assert(p0.ok);assert.equal(p0.trees.length,300);assert.equal(p0.more,true);assert.equal(p1.trees.length,5);assert.equal(p1.more,false);
    assert.equal(new Set([...p0.trees,...p1.trees].map(t=>t.id)).size,305);
    const jan=await call('monthly','forest_month',{month:'2026-01'});assert.equal(jan.trees.length,1);assert.equal(jan.trees[0].id,'monthly-jan');
    const other=await call('outsider-monthly','forest_month',{month:'2026-02',forestId:s.forest.id});assert.equal(other.trees.length,0);
    assert.equal((await call('monthly','forest_month',{month:'2026-13'})).ok,false);
    assert.equal((await call('monthly','forest_month',{month:'2026-02',page:-1})).ok,false);
  });
  const pass='Forest-test-2026!',nextPass='Forest-new-2026!';
  let accountForest, accountUid;
  await check('registration retains anonymous records, active timer and partnership; password is salted and hashed',async()=>{
    const initial=await call('acct','plant',{tree:'oak',minutes:25,goal:'学习'});accountForest=initial.forest.id;
    accountUid=sqlite.prepare('SELECT uid FROM forest_members WHERE forest_id=?').get(accountForest).uid;
    const invite=(await call('acct','invite_create')).invitation.token;
    await call('acct-partner','invite_accept',{token:invite,confirmSharing:true});
    const registered=await call('acct','account_register',{username:'森林十九',password:pass});assert(registered.ok,registered.error);
    assert.equal(registered.me.account,'森林十九');assert.equal(registered.forest.id,accountForest);assert.equal(registered.active.id,initial.active.id);assert.equal(registered.forest.members.length,2);
    assert((await call('acct-partner','account_register',{username:'林间伙伴',password:pass})).ok);
    const stored=sqlite.prepare('SELECT * FROM accounts ORDER BY username').all();assert.equal(stored.length,2);assert.notEqual(stored[0].salt,stored[1].salt);assert.notEqual(stored[0].password_hash,stored[1].password_hash);assert(!JSON.stringify(stored).includes(pass));
    assert.equal((await call('duplicate-account','account_register',{username:'森林十九',password:pass})).ok,false);
    jars['legacy-account-bypass']='forest_id='+accountUid;assert.equal((await call('legacy-account-bypass','snapshot')).me.account,null);
    assert.equal((await call('acct','device_create')).ok,false);
  });
  await check('password login restores exact active session; logout and password changes revoke sessions',async()=>{
    assert.equal((await call('phone','account_login',{username:'森林十九',password:'incorrect-password'})).ok,false);
    const login=await call('phone','account_login',{username:'森林十九',password:pass});assert(login.ok,login.error);assert.equal(login.forest.id,accountForest);assert.equal(login.active.id,(await call('acct','snapshot')).active.id);
    const oldCookie=jars.phone;await call('phone','account_logout');jars.replay=oldCookie;assert.equal((await call('replay','snapshot')).me.account,null);
    await call('phone','account_login',{username:'森林十九',password:pass});
    const change=await call('acct','account_password',{oldPassword:pass,password:nextPass});assert(change.ok,change.error);assert.equal((await call('phone','snapshot')).me.account,null);
    assert.equal((await call('phone','account_login',{username:'森林十九',password:pass})).ok,false);
    assert((await call('phone','account_login',{username:'森林十九',password:nextPass})).ok);
    const busy=await call('busy-switch','plant',{tree:'oak',minutes:15});assert(busy.active);assert.equal((await call('busy-switch','account_login',{username:'森林十九',password:nextPass})).ok,false);
  });
  await check('stopwatch is server-timed, shared across logins, idempotently finished and enforces ownership',async()=>{
    now+=26*60000;await call('acct','snapshot');const before=await call('acct','snapshot');
    const start=await call('acct','plant',{mode:'stopwatch',tree:'pine',minutes:25,goal:'阅读',quick:true});assert(start.ok,start.error);assert.equal(start.active.mode,'stopwatch');assert.equal(start.active.quick,false);
    const mobile=await call('phone','snapshot');assert.equal(mobile.active.startedAt,start.active.startedAt);assert.equal(mobile.active.endsAt,start.active.endsAt);
    const partner=await call('acct-partner','snapshot');assert(partner.forest.members.some(m=>m.active?.id===start.active.id));
    assert.equal((await call('acct-partner','finish_stopwatch',{id:start.active.id})).ok,false);
    now+=95000;const done=await call('phone','finish_stopwatch',{id:start.active.id});assert(done.ok,done.error);assert.equal(done.active,null);assert.equal(done.records[0].minutes,1);assert.equal(done.records[0].finishedAt-start.active.startedAt,95000);assert.equal(done.forest.totals.minutes,before.forest.totals.minutes+1);
    await call('acct','finish_stopwatch',{id:start.active.id});assert.equal(sqlite.prepare("SELECT count(*) AS n FROM forest_notifications WHERE id=?").get('finish:'+start.active.id).n,1);
    const quick=await call('acct','plant',{mode:'stopwatch',tree:'pine',minutes:25});now+=15000;const short=await call('acct','finish_stopwatch',{id:quick.active.id});assert.equal(short.records[0].minutes,0);
    const timed=await call('acct','plant',{mode:'stopwatch',minutes:25});now+=45*60000;const harvest=await call('acct','finish_stopwatch',{id:timed.active.id});assert.equal(harvest.records[0].tree,'maple');
    const max=await call('acct','plant',{mode:'stopwatch',tree:'pine',minutes:25});now+=86400001;const cap=await call('acct','snapshot');assert.equal(cap.active,null);assert.equal(cap.records[0].minutes,1440);assert.equal(cap.records[0].finishedAt,max.active.endsAt);assert.equal(cap.records[0].tree,'oak');
    const countdown=await call('acct','plant',{tree:'oak',minutes:25});assert.equal((await call('acct','finish_stopwatch',{id:countdown.active.id})).ok,false);
  });
  await check('passwords allow one character and more than 128 characters, while rejecting empty passwords',async()=>{
    assert.equal((await call('empty-pass','account_register',{username:'空密码测试',password:''})).ok,false);
    for(const [who,value] of [['short-pass','短'],['long-pass','花'.repeat(256)]]){
      const reg=await call(who,'account_register',{username:who,password:value});assert(reg.ok,reg.error);
      await call(who,'account_logout');const login=await call(who,'account_login',{username:who,password:value});assert(login.ok,login.error);
      assert((await call(who,'account_password',{oldPassword:value,password:'x'})).ok);
      await call(who,'account_logout');assert((await call(who,'account_login',{username:who,password:'x'})).ok);
    }
  });
  await check('login attempts are persistently rate limited without changing account state',async()=>{
    now+=900001;
    for(let i=0;i<10;i++)assert.equal((await call('guessing','account_login',{username:'森林十九',password:'incorrect-password'})).ok,false);
    const limited=await call('guessing','account_login',{username:'森林十九',password:nextPass});assert.equal(limited.ok,false);assert(limited.error.includes('尝试次数'));
    assert.equal((await call('acct','snapshot')).me.account,'森林十九');
  });
  await check('iPhone automation is read-only, user-scoped, revocable, expiring and invalidated on password change',async()=>{
    assert.equal((await call('ios-anon','iphone_token_create')).ok,false);
    await call('ios-owner','account_register',{username:'iphone-owner',password:'a'});
    const read=key=>worker.fetch(new Request('https://forest.test/iphone-focus?key='+key),{DB:db,FOREST_TEST:true});
    let made=await call('ios-owner','iphone_token_create');assert(made.ok,made.error);const first=made.automation.token;
    let response=await read(first);assert.equal(await response.text(),'0');assert.equal(response.headers.get('Set-Cookie'),null);assert.equal(response.headers.get('Cache-Control'),'no-store');
    const invite=(await call('ios-owner','invite_create')).invitation.token;await call('ios-partner','invite_accept',{token:invite,confirmSharing:true});await call('ios-partner','plant',{minutes:25,tree:'pine'});assert.equal(await (await read(first)).text(),'0');
    const grown=await call('ios-owner','plant',{mode:'stopwatch',minutes:25,tree:'oak',goal:'仅本人可见'});assert.equal(await (await read(first)).text(),'1');
    await call('ios-owner','finish_stopwatch',{id:grown.active.id});assert.equal(await (await read(first)).text(),'0');
    await call('ios-owner','plant',{minutes:25,tree:'oak',quick:true});now+=11000;assert.equal(await (await read(first)).text(),'0');assert.equal((await call('ios-owner','snapshot')).records[0].status,'completed');
    made=await call('ios-owner','iphone_token_create');assert.equal((await read(first)).status,401);const second=made.automation.token;
    await call('ios-owner','iphone_token_revoke');assert.equal((await read(second)).status,401);
    made=await call('ios-owner','iphone_token_create');const third=made.automation.token;sqlite.prepare('UPDATE iphone_tokens SET expires_at=? WHERE uid=(SELECT uid FROM accounts WHERE username=?)').run(now-1,'iphone-owner');assert.equal((await read(third)).status,401);
    made=await call('ios-owner','iphone_token_create');const fourth=made.automation.token;await call('ios-owner','account_password',{oldPassword:'a',password:'b'});assert.equal((await read(fourth)).status,401);
    assert.equal((await read('bad')).status,401);
    assert.equal((await worker.fetch(new Request('https://forest.test/iphone-focus?key='+fourth,{method:'POST'}),{DB:db})).status,405);
  });
  console.log(
    `\n${passed} shared-forest integration checks passed against actual SQLite migrations.`,
  );
} finally {
  Date.now = realNow;
  sqlite.close();
}
