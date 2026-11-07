import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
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
    "both members start immediately with independent tree species, goals and deadlines",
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
      const uid = jars.old.split("=")[1],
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
      assert(!html.includes("data-mode="));
      assert(!html.includes("一起开始专注"));
    },
  );
  await check('cached room clients receive an upgrade instruction and new pages bypass old asset caches', async()=>{
    const response=await call('old','get',{code:'765432'});
    assert.equal(response.ok,false);assert(response.error.includes('刷新'));
    assert((await call('old','snapshot')).active);
    const html = await readFile("web/index.html", "utf8");
    assert(html.includes("/app.js?v=shared-forest-2.0.1"));
    assert(html.includes("/style.css?v=forest-weather-1"));
    assert(html.includes("/weather.js?v=1"));
  });
  await check("weather queries validate coordinates, round location and handle provider failure", async () => {
    const get = (path) => worker.fetch(new Request("https://forest.test/api/weather" + path), {});
    const realFetch = globalThis.fetch;
    const upstream = [];
    globalThis.fetch = async (url) => {
      upstream.push(url);
      if (url.pathname === "/v1/search") return Response.json({
        results: [{ name: "杭州", admin1: "浙江", country: "中国", latitude: 30.2765, longitude: 120.1551 }],
      });
      if (url.searchParams.get("latitude") === "0.0") return new Response(null, { status: 503 });
      return Response.json({
        current: { weather_code: 61, temperature_2m: 18, is_day: 1, time: 1794000000 },
        daily: { sunrise: [1793990000], sunset: [1794030000] },
      });
    };
    try {
      assert.equal((await get("?lat=&lon=120")).status, 400);
      assert.equal((await get("?lat=91&lon=120")).status, 400);
      assert.equal(upstream.length, 0);
      const { cities } = await (await get("/cities?q=杭州")).json();
      assert.deepEqual(cities, [{ name: "杭州", region: "浙江 · 中国", lat: 30.3, lon: 120.2 }]);
      const data = await (await get("?lat=30.2765&lon=120.1551")).json();
      assert.equal(data.code, 61);
      assert.equal(data.observedAt, 1794000000000);
      assert.equal(upstream[1].searchParams.get("latitude"), "30.3");
      assert.equal(upstream[1].searchParams.get("longitude"), "120.2");
      assert.deepEqual(await (await get("?lat=30.3&lon=120.2")).json(), data);
      assert.equal(upstream.length, 2);
      assert.equal((await get("?lat=0&lon=0")).status, 503);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
  console.log(
    `\n${passed} shared-forest integration checks passed against actual SQLite migrations.`,
  );
} finally {
  Date.now = realNow;
  sqlite.close();
}
