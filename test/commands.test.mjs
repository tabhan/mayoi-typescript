// Go to Project Definition, Rebuild Index and Install Missing Language Servers, run against a stand-in for Mayoi
// (test/mayoi.mjs): the build without a server, a running server's answers, and the install prompt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fixtureCopy, runServerResolver } from "./helpers.mjs";
import { Client } from "./client.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
const plugin = canRun ? await load(new URL("../plugin/main.ts", import.meta.url).href) : null;
const STORAGE = ".mayoi/tabhan-typescript";
const builds = () => mayoi.runs.filter((r) => r.command === "sh" && r.args[4] === "index").length; // the resolver in index mode

test("Go to Project Definition in a folder never opened: builds the index, then the type box and the search box", opts, async () => {
  const root = fixtureCopy();
  mayoi.reset(root);
  mayoi.answers.push((items) => items.findIndex((i) => i.label === "Workflows"));
  mayoi.answers.push((items) => items.findIndex((i) => i.label === "create-brand"));
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.deepEqual(mayoi.failures, []);
  assert.deepEqual(mayoi.progress, ["Indexing the project…"]);
  assert.equal(builds(), 1);
  const types = mayoi.picks[0].items;
  assert.equal(types[0].label, "All types");
  assert.deepEqual(types.slice(1).map((t) => t.label), ["Workflows", "Steps", "Workflow hooks", "Events", "API routes", "Modules and container keys",
    "Admin widget zones", "Subscribers", "Links", "Scheduled jobs", "Payload collections", "Payload globals", "Puck blocks", "Test steps"]);
  assert.deepEqual(mayoi.picks[1].items.map((i) => i.label), ["create-brand", "create-products"]);
  assert.deepEqual(mayoi.opened, [{ path: "apps/backend/src/workflows/create-brand.ts", line: 9 }]);
  assert.ok(mayoi.logs.some((l) => /^Go to Project Definition: 2 items; list \d+ ms, items \d+ ms/.test(l)), mayoi.logs.join("\n"));

  // Again: nothing is built, the file is read once.
  mayoi.answers.push((items) => items.findIndex((i) => i.label === "All types"));
  mayoi.answers.push(() => undefined);
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.equal(builds(), 1);
  assert.equal(mayoi.reads.filter((p) => p.endsWith("items.json")).length, 1);
  assert.ok(mayoi.picks[3].items.length > 40);
  assert.equal(mayoi.opened.length, 1);
});

test("Go to Project Definition in a folder with no Medusa code says so", opts, async () => {
  const root = fixtureCopy("empty");
  mayoi.reset(root);
  await mayoi.run("tabhan-typescript.goToDefinition");
  assert.deepEqual(mayoi.failures, []);
  assert.match(mayoi.notes[0], /No names were found/);
  assert.equal(mayoi.picks.length, 0);
});

test("Rebuild Index: a running server builds again and answers with the token", opts, async () => {
  const root = fixtureCopy();
  mayoi.reset(root);
  const c = new Client(runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls" }), root);
  try {
    await c.initialize();
    c.open("apps/backend/src/subscribers/brand-created.ts", "typescript");
    for (let i = 0; i < 60 && !existsSync(join(root, STORAGE, "items.json")); i++) await new Promise((r) => setTimeout(r, 100));
    mayoi.documents = [{ language: "typescript" }];
    await mayoi.emit("editor.open", { language: "typescript", path: join(root, "apps/backend/src/subscribers/brand-created.ts") });
    rmSync(join(root, STORAGE, "items.json"));
    await mayoi.run("tabhan-typescript.rebuildIndex");
    assert.deepEqual(mayoi.failures, []);
    assert.deepEqual(mayoi.notes, ["Index rebuilt."]);
    assert.equal(builds(), 0, "the server did it");
    assert.ok(mayoi.progress.includes("Waiting for the language servers…"));
    const items = JSON.parse(readFileSync(join(root, STORAGE, "items.json"), "utf8"));
    assert.ok(items.some((i) => i.label === "create-brand"));
    assert.match(readFileSync(join(root, STORAGE, "reindex.done"), "utf8"), /^\d+$/);
  } finally { c.kill(); }
});

test("Install Missing Language Servers: says what is missing and how to install it", opts, async () => {
  const root = fixtureCopy();
  mayoi.reset(root);
  mayoi.settings = { path: "no-such-tsls" };
  await mayoi.run("tabhan-typescript.installServers");
  assert.deepEqual(mayoi.failures, []);
  assert.match(mayoi.notes[0], /typescript-language-server was not found as no-such-tsls \(the path setting\)/);
  mayoi.settings = {};
});
