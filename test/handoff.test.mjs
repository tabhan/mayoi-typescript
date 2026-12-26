// The keys shared with the Symfony and Oro plugins: each folder gets the plugin it is for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canRun, commands, load, mayoi } from "./mayoi.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
if (canRun) await load(new URL("../plugin/main.ts", import.meta.url).href);

function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), "tabhan-key-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of files) writeFileSync(join(root, f), "{}");
  return root;
}
// The Oro plugin's commands, answering as it does: taken only in its own folders.
function oro(t, takes) {
  const got = [];
  for (const c of ["goToOroSymbol", "rebuildIndex"]) {
    const d = commands.register("tabhan-oro." + c, (arg) => { got.push(c + " " + arg); return takes; });
    t.after(() => d.dispose());
  }
  return got;
}

test("an Oro project gets the Oro search, also with a package.json; a JavaScript one keeps this one", opts, async (t) => {
  const got = oro(t, true);
  mayoi.reset(folder(t, ["composer.json", "package.json"]));
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.deepEqual(got, ["goToOroSymbol handoff"]);
  assert.equal(mayoi.picks.length + mayoi.runs.length, 0);
  // Handed one, it is never handed on; the second command is always this plugin's.
  assert.equal(await mayoi.run("tabhan-typescript.goToDefinition", "handoff"), true);
  await mayoi.run("tabhan-typescript.goToJsDefinition");
  assert.deepEqual(got, ["goToOroSymbol handoff"]);
  mayoi.reset(folder(t, ["package.json"]));
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.deepEqual(got, ["goToOroSymbol handoff"]);
});

test("a PHP folder without package.json is not taken when handed over; off says why when no other takes it", opts, async (t) => {
  const got = oro(t, false);
  mayoi.reset(folder(t, ["composer.json"]));
  assert.equal(await mayoi.run("tabhan-typescript.goToDefinition", "handoff"), false);
  assert.equal(await mayoi.run("tabhan-typescript.rebuildIndex", "handoff"), false);
  assert.deepEqual(got, []);
  mayoi.reset(folder(t, ["package.json"]));
  mayoi.settings = { active: "off" };
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.deepEqual(got, ["goToOroSymbol handoff"]);
  assert.match(mayoi.notes.join(), /is off in this folder/);
});

test("Rebuild Index in a PHP project without package.json is the Oro plugin's alone", opts, async (t) => {
  const got = oro(t, true);
  mayoi.reset(folder(t, ["composer.json"]));
  await mayoi.run("tabhan-typescript.rebuildIndex");
  assert.deepEqual(got, ["rebuildIndex handoff"]);
  assert.equal(mayoi.runs.length, 0);
});

test("where there is nothing of its own, no command shows a box, asks or stores anything", opts, async (t) => {
  mayoi.reset(folder(t, ["README.md"]));
  for (const c of ["goToDefinition", "goToJsDefinition", "rebuildIndex", "installServers"]) await mayoi.run("tabhan-typescript." + c);
  assert.equal(mayoi.picks.length + mayoi.progress.length + mayoi.runs.length + mayoi.storageWrites, 0);
  assert.equal(mayoi.notes.length, 4);
  for (const n of mayoi.notes) assert.match(n, /needs a JavaScript or TypeScript project/);
});

test("a project in a subfolder: its server indexes there", (t) => {
  const root = folder(t, []);
  mkdirSync(join(root, "apps/web"), { recursive: true });
  writeFileSync(join(root, "apps/web/package.json"), "{}");
  const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
  const server = manifest.contributes.languageServers[0];
  const r = spawnSync(server.resolve.command, server.resolve.args, { input: JSON.stringify({ root, settings: {} }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).args.includes(join(root, "apps/web")));
});
