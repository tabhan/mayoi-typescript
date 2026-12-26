// package.json "imports" (#src/...): module names resolve, and a constant imported that way is the package's own,
// not the first of its name elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fixtureCopy } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const { resolve } = require("../src/server/js.js");

const put = (root, f, text) => {
  mkdirSync(dirname(join(root, f)), { recursive: true });
  writeFileSync(join(root, f), text);
};
const pkg = (name) => JSON.stringify({ name, dependencies: { "@medusajs/framework": "*" },
  imports: { "#src/*.ts": "./src/*.ts", "#src/*": "./src/*", "#cond": { types: "./src/events.ts" } } });
const SUB = 'import { AreaEvents } from "#src/events"\nexport default async function h() {}\nexport const config = { event: AreaEvents.CREATED }\n';

function project() {
  const root = fixtureCopy();
  for (const n of ["alpha", "beta"]) {
    put(root, `packages/${n}/package.json`, pkg(`@fixture/${n}`));
    put(root, `packages/${n}/src/events.ts`, `export const AreaEvents = { CREATED: "${n}.created" }\n`);
  }
  put(root, "packages/beta/src/view.tsx", "export const View = 1\n");
  put(root, "packages/beta/src/data.json", "{}\n");
  put(root, "packages/beta/src/subscribers/area.ts", SUB);
  return root;
}

test("#names resolve by the nearest package.json's imports", () => {
  const root = project();
  const from = join(root, "packages/beta/src/subscribers/area.ts");
  const at = (name) => { const f = resolve(root, name, from); return f && f.slice(root.length + 1); };
  assert.equal(at("#src/events"), "packages/beta/src/events.ts");
  assert.equal(at("#src/events.ts"), "packages/beta/src/events.ts");
  assert.equal(at("#src/events.js"), "packages/beta/src/events.ts");
  assert.equal(at("#src/view"), "packages/beta/src/view.tsx");
  assert.equal(at("#src/data.json"), "packages/beta/src/data.json");
  assert.equal(at("#src/events?raw"), "packages/beta/src/events.ts");
  assert.equal(at("#cond"), "packages/beta/src/events.ts");
  assert.equal(at("#other/events"), null);
});

test("a constant imported through #src is the one of the importing package", async () => {
  const root = project();
  const index = new Index(root);
  await index.build();
  const events = index.resolved().events;
  assert.equal(events.get("beta.created").subs.length, 1);
  assert.equal(events.get("alpha.created").subs.length, 0);
});
