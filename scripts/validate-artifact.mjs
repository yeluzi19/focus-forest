import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workerPath = resolve(projectRoot, "dist/server/index.js");
const manifestPath = resolve(projectRoot, "dist/.openai/hosting.json");

const [source, manifest] = await Promise.all([
  readFile(workerPath, "utf8"),
  readFile(manifestPath, "utf8"),
]);
JSON.parse(manifest);

// A data URL forces ESM parsing even though the generated output has no package.json.
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const workerModule = await import(moduleUrl);
assert.equal(
  typeof workerModule.default?.fetch,
  "function",
  `${pathToFileURL(workerPath)} must export default.fetch`,
);

console.log("Artifact is valid ESM and exports default.fetch");
const homepage=await workerModule.default.fetch(new Request('https://artifact.test/'),{});
assert.equal(homepage.status,200,'bundled home page must be available');
const html=await homepage.text();assert(html.includes('我们的森林'));assert(!html.includes('data-mode='));
for(const path of ['/app.js','/style.css','/weather.js','/assets/oak.png','/assets/pine.png','/assets/sakura.png']){
 const res=await workerModule.default.fetch(new Request('https://artifact.test'+path),{});assert.equal(res.status,200,`missing bundled asset: ${path}`);assert((await res.arrayBuffer()).byteLength>0);
}
console.log('All application assets are embedded and served from the same origin.');
