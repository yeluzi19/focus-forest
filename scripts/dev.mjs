import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import worker from "../worker/index.js";
await mkdir(".openai", { recursive: true });
const sqlite = new DatabaseSync(".openai/local-preview.sqlite");
sqlite.exec(
  "PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS __local_migrations(name TEXT PRIMARY KEY)",
);
for (const file of (await readdir("drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort())
  if (
    !sqlite
      .prepare("SELECT name FROM __local_migrations WHERE name=?")
      .get(file)
  ) {
    sqlite.exec("BEGIN");
    try {
      sqlite.exec(await readFile("drizzle/" + file, "utf8"));
      sqlite
        .prepare("INSERT INTO __local_migrations(name) VALUES (?)")
        .run(file);
      sqlite.exec("COMMIT");
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  }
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
      const results = statements.map((s) => s._run());
      sqlite.exec("COMMIT");
      return results;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  },
};
const port = Number(process.env.FOREST_PORT || 4175),
  root = resolve("web"),
  types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
  };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/weather")) {
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 16384) {
          res.writeHead(413);
          res.end();
          return;
        }
        parts.push(part);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers))
        if (v) headers.set(k, Array.isArray(v) ? v.join(",") : v);
      const request = new Request(url, {
        method: req.method,
        headers,
        ...(!["GET", "HEAD"].includes(req.method)
          ? { body: Buffer.concat(parts) }
          : {}),
      });
      const response = await worker.fetch(request, {
        DB: db,
        FOREST_TEST: true,
      });
      const out = Object.fromEntries(response.headers);
      if (out["set-cookie"])
        out["set-cookie"] = out["set-cookie"].replace("; Secure", "");
      res.writeHead(response.status, out);
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const path = resolve(
      root,
      "." +
        decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (!path.startsWith(root + sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const bytes = await readFile(path);
    res.writeHead(200, {
      "Content-Type": types[extname(path)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(bytes);
  } catch (e) {
    console.error(e.message);
    res.writeHead(404);
    res.end("Not found");
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Forest preview ready: http://127.0.0.1:${port}`),
);
process.on("SIGINT", () =>
  server.close(() => {
    sqlite.close();
    process.exit(0);
  }),
);
