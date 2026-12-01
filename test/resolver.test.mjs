// The resolver Mayoi runs on the folder's machine (sh and the launcher; node src/local/typescript.cjs for a local
// folder), and what the server does with files that are not what it expects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fixtureCopy, repo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);

test("resolver: node runs the server from the storage folder; typescript-language-server goes in the environment", () => {
  const root = fixtureCopy();
  const r = runServerResolver("tabhan-typescript.typescript", root, { args: ["--stdio", "--log-level=1"], tsserverPath: "/x/tsserver.js" });
  assert.equal(r.command, process.execPath);
  assert.match(r.args.at(-3), /\.mayoi\/tabhan-typescript\/server-\w+\.js$/);
  assert.deepEqual(r.args.slice(-2), ["typescript", root]);
  assert.ok(existsSync(r.args.at(-3)), "the server script is written once per version");
  assert.equal(r.env.TABHAN_PLUGIN, "tabhan-typescript");
  const up = r.env.TABHAN_TS_UPSTREAM && JSON.parse(r.env.TABHAN_TS_UPSTREAM);
  if (up) {
    assert.deepEqual(up.args, ["--stdio", "--log-level=1"]);
    assert.deepEqual(r.initializationOptions, { tsserver: { path: "/x/tsserver.js" } });
  }
});

test("resolver: without typescript-language-server the server runs alone; storagePath moves the folder", () => {
  const root = fixtureCopy();
  const r = runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls", storagePath: ".cache/medusa" });
  assert.equal(r.env.TABHAN_TS_UPSTREAM, undefined);
  assert.match(r.args.at(-3), /\.cache\/medusa\/server-/);
});

test("resolver: the storage folder is added once to the Git exclude file, and not when autoExcludeCache is off", () => {
  const root = fixtureCopy();
  execFileSync("git", ["init", "-q"], { cwd: root });
  runServerResolver("tabhan-typescript.typescript", root, { path: "x" });
  runServerResolver("tabhan-typescript.typescript", root, { path: "x" });
  const exclude = readFileSync(join(root, ".git/info/exclude"), "utf8");
  assert.equal(exclude.split("\n").filter((l) => l === "/.mayoi/tabhan-typescript/").length, 1);
  const other = fixtureCopy();
  execFileSync("git", ["init", "-q"], { cwd: other });
  runServerResolver("tabhan-typescript.typescript", other, { path: "x", autoExcludeCache: false });
  assert.ok(!readFileSync(join(other, ".git/info/exclude"), "utf8").includes("tabhan-typescript"));
});

test("resolver: node finds itself without nvm on the PATH, and a local folder runs the same resolver with node alone", () => {
  const root = fixtureCopy();
  const bare = runServerResolver("tabhan-typescript.typescript", root, { path: "x" }, { HOME: process.env.HOME, PATH: "/usr/bin:/bin", NVM_DIR: process.env.NVM_DIR || "" });
  assert.ok(bare.command.endsWith("/node"));
  const local = spawnSync(process.execPath, [join(repo, "src/local/typescript.cjs")], { input: JSON.stringify({ root, settings: { path: "x" } }), encoding: "utf8" });
  assert.equal(local.status, 0, local.stderr);
  assert.deepEqual(JSON.parse(local.stdout).args.slice(-2), ["typescript", root]);
});

test("the index mode builds once, writes items.json and the answer to the token, then ends", () => {
  const root = fixtureCopy();
  const r = runServerResolver("tabhan-typescript.typescript", root, {});
  const out = spawnSync(r.command, [...r.args.slice(0, -2), "index", root, "12345"], { env: { ...process.env, ...r.env }, encoding: "utf8", timeout: 30000 });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stderr, /indexed \{"event":\d+,"workflow":2/);
  const dir = dirname(r.args.at(-3));
  assert.ok(JSON.parse(readFileSync(join(dir, "items.json"), "utf8")).length > 40);
  assert.equal(readFileSync(join(dir, "reindex.done"), "utf8"), "12345");
});

test("files that are not what they should be do not stop the index or the answers", async () => {
  const root = fixtureCopy();
  const src = join(root, "apps/backend/src");
  writeFileSync(join(src, "binary.ts"), Buffer.from([0, 159, 146, 150, 0, 255, 34, 39, 96]));
  writeFileSync(join(src, "unterminated.ts"), 'export const x = `never closed ${ "a" \nconst s = "unclosed\nexport const config = { event: [\n');
  writeFileSync(join(src, "minified.ts"), "const a=" + '"x.y",'.repeat(60000) + "1;\n");
  mkdirSync(join(src, "deep/a/b/c/d/e/f"), { recursive: true });
  writeFileSync(join(src, "deep/a/b/c/d/e/f/route.ts"), "export const GET = () => {}\n");
  writeFileSync(join(src, "big.ts"), "export const big = '" + "x".repeat(3 * 1024 * 1024) + "'\n");
  const c = new Client(runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls" }), root);
  try {
    await c.initialize();
    const sub = "apps/backend/src/subscribers/brand-created.ts";
    c.open(sub, "typescript");
    c.open("apps/backend/src/binary.ts", "typescript");
    c.open("apps/backend/src/unterminated.ts", "typescript");
    c.open("apps/backend/src/minified.ts", "typescript");
    const t = Date.now();
    const r = await c.request("textDocument/definition", c.at(sub, '"brand.audited"', 3));
    assert.deepEqual(places(root, r), ["apps/backend/src/workflows/create-brand.ts:15"]);
    assert.ok(Date.now() - t < 3000, "answered in " + (Date.now() - t) + " ms");
    // Odd positions answer nothing, not an error.
    for (const p of [{ line: 0, character: 0 }, { line: 999, character: 5 }, { line: 0, character: 99999 }]) {
      assert.equal(await c.request("textDocument/definition", { textDocument: { uri: c.uri("apps/backend/src/minified.ts") }, position: p }).then((x) => (x || []).length), 0);
    }
    assert.equal(await c.request("textDocument/hover", { textDocument: { uri: c.uri("nope.ts") }, position: { line: 0, character: 0 } }), null);
    assert.ok(!/TypeError|ReferenceError/.test(c.stderr), c.stderr);
  } finally { c.kill(); }
});
