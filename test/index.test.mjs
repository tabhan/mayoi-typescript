// The index of the fixture project: discovery of workspace packages, every kind of name, and the framework's compiled code.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fixtureCopy } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { Index, discover, pnpmGlobs, matchRoutes, segments, routeUrl } = require("../src/server/index.js");
const { extract } = require("../src/server/extract.js");

let root, index, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);

before(async () => {
  root = fixtureCopy();
  index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("packages: the workspace packages that depend on @medusajs, not the others", () => {
  assert.deepEqual(discover(root).map((p) => p.dir.replace(root + "/", "")).sort(),
    ["apps/backend", "apps/cms", "apps/storefront", "apps/web", "packages/e2e", "packages/shared"], "Medusa, Payload, Puck and playwright-bdd packages, and the workspace package a Medusa package imports");
  assert.ok(!R.strs.has("plain.noise") && !R.events.has("plain.noise"), "packages/plain has no Medusa dependency");
  assert.deepEqual(pnpmGlobs("packages:\n  - 'apps/*'\n  - \"packages/*\"\n  - !x\nother: 1\n"), ["apps/*", "packages/*", "!x"]);
});

test("events: constants, framework builders, emitters and subscribers", () => {
  const e = (n) => R.events.get(n);
  assert.deepEqual(e("brand.created").decls.map(rel), ["apps/backend/src/lib/events.ts:2"]);
  assert.deepEqual(e("brand.created").emits.map(rel), ["apps/backend/src/workflows/create-brand.ts:14"]);
  assert.deepEqual(e("brand.created").subs.map(rel), ["apps/backend/src/subscribers/brand-created.ts:10"]);
  assert.deepEqual(e("brand.audited").subs.map(rel), ["apps/backend/src/subscribers/brand-created.ts:10"], "an array of events");
  assert.deepEqual(e("brand.fetched").emits.map(rel), ["apps/backend/src/api/store/custom/[id]/route.ts:3"], "eventBus.emit({name})");
  assert.ok(!R.events.has("comment.only"), "an example in a comment is no emitter");
  // buildEventNamesFromEntityName: the module name is the prefix, the entity name is kebab-cased.
  assert.ok(e("product.product.created"));
  assert.deepEqual(e("product.product-variant.updated").decls.map(rel), ["node_modules/@medusajs/utils/dist/product/events.js:10"]);
  assert.equal(R.lookupConst("ProductEvents.PRODUCT_VARIANT_UPDATED").value, "product.product-variant.updated");
  assert.equal(e("product.created").emits.length, 1, "emitEventStep in compiled code, through ProductWorkflowEvents");
  assert.equal(e("payment.webhook_received").subs.length, 1, "a compiled enum and a core subscriber");
  assert.equal(e("product.product.created").subs.map(rel)[0], "apps/backend/src/subscribers/product-created.ts:6");
});

test("workflows, steps and hooks, with their owners", () => {
  assert.deepEqual(R.workflows.get("create-brand").map(rel), ["apps/backend/src/workflows/create-brand.ts:9"]);
  assert.equal(R.workflows.get("create-brand")[0].varName, "createBrandWorkflow");
  assert.deepEqual(R.steps.get("create-brand-step").map(rel), ["apps/backend/src/workflows/steps/create-brand-step.ts:3"]);
  assert.equal(R.workflows.get("create-products")[0].core, true, "an id kept in a constant of compiled code");
  const h = R.hooks.get("brandCreated")[0];
  assert.deepEqual([h.owner, h.workflowId, rel(h)], ["createBrandWorkflow", "create-brand", "apps/backend/src/workflows/create-brand.ts:13"]);
  assert.equal(R.hooks.get("productsCreated")[0].workflowId, "create-products");
  assert.deepEqual(R.handlers.get("brandCreated").map((x) => [x.recv, rel(x)]), [["createBrandWorkflow", "apps/backend/src/workflows/hooks/brand-created.ts:3"]]);
});

test("routes: file convention, params, methods, framework routes, middleware matchers", () => {
  const by = Object.fromEntries(R.routes.map((r) => [r.url, r]));
  assert.deepEqual(Object.keys(by), ["/admin/brands", "/admin/products/:id", "/store/custom", "/store/custom/:id", "/store/products"]);
  assert.deepEqual(by["/store/custom"].methods.map((m) => m.method), ["GET", "POST"], "const and function exports");
  assert.deepEqual(by["/admin/products/:id"].methods.map((m) => m.method), ["GET", "POST"], "compiled exports");
  assert.equal(by["/store/products"].core, true);
  assert.deepEqual(R.urls.filter((u) => u.matcher).map((u) => u.value), ["/store/custom*", "/admin/brands"]);
  assert.equal(routeUrl("/a/api", "/a/api/(group)/store/[...rest]/route.ts"), "/store/*");
});

test("route matching: literal segments beat parameters; templates and wildcards", () => {
  const url = (v, m) => matchRoutes(R.routes, v, m).map((r) => r.url);
  assert.deepEqual(url("/store/custom/123"), ["/store/custom/:id"]);
  assert.deepEqual(url("/store/custom/${id}"), ["/store/custom/:id"]);
  assert.deepEqual(url("${base}/store/custom"), ["/store/custom"]);
  assert.deepEqual(url("/store/custom?limit=2"), ["/store/custom"]);
  assert.deepEqual(url("/store/custom*", true), ["/store/custom", "/store/custom/:id"]);
  assert.deepEqual(url("/admin/products/:id", true), ["/admin/products/:id"]);
  assert.deepEqual(url("/nothing/here"), []);
  assert.deepEqual(segments("/a/${x}-b/c"), ["a", ":_", "c"]);
});

test("container keys: custom modules, core modules, registration keys", () => {
  const k = (n) => R.keys.get(n);
  assert.deepEqual(k("brand").modules.map(rel), ["apps/backend/src/modules/brand/index.ts:5"], "the name is a constant of another file");
  assert.equal(k("brand").modules[0].service, "BrandModuleService");
  assert.deepEqual(k("product").modules.map(rel), ["node_modules/@medusajs/product/dist/index.js:2"]);
  assert.deepEqual(k("query").consts.map(rel), ["node_modules/@medusajs/utils/dist/common/container.js:3"]);
  assert.ok(k("brand").uses.length >= 1);
});

test("zones, subscribers, jobs, links", () => {
  assert.deepEqual(R.zones.get("product.details.after").uses.map(rel).sort(), ["apps/backend/src/admin/widgets/order-multi.tsx:4", "apps/backend/src/admin/widgets/product-brand.tsx:6"]);
  assert.equal(R.zones.get("product.details.after").decl.line, 10);
  assert.ok(!R.zones.has("not.azone"), "only the widget constants of the admin package");
  assert.deepEqual(R.jobs.map((j) => [j.name, j.schedule]), [["sync-brands", "0 * * * *"]]);
  assert.deepEqual(R.links.map((l) => l.name), ["product - brand"]);
  assert.equal(R.subscribers.length, 3);
});

test("an edit of an open file updates the index in place", () => {
  const file = join(root, "apps/backend/src/subscribers/product-created.ts");
  const gen = index.gen;
  index.update(file, 'export const config = { event: "brand.edited" }\n');
  const r = index.resolved();
  assert.ok(index.gen > gen);
  assert.equal(r.events.get("brand.edited").subs.length, 1);
  assert.equal(r.events.get("product.product.created").subs.length, 0);
  index.update(file, null);
  assert.equal(index.resolved().subscribers.length, 2);
});

test("extract: names written another way", () => {
  const f = extract('export const config = { event: [A.B, "x.y",\n `z.w`] }\nconst E = { A: "a.b" }\nenum K { P = "k.p" }', { file: "/p/src/subscribers/a.ts", project: true });
  assert.deepEqual(f.subscriber.events.map((e) => e.lit || e.ref), ["A.B", "x.y", "z.w"]);
  assert.deepEqual(f.consts.map((c) => c.key + "=" + c.value), ["E.A=a.b", "K.P=k.p"]);
});

test("a rebuild keeps answering from the old index, and edits during a build are not lost", async () => {
  const idx = new Index(fixtureCopy());
  const file = join(idx.root, "apps/backend/src/subscribers/product-created.ts");
  // Before the first build is done: an edit is queued and applied after it.
  const first = idx.build();
  idx.update(file, 'export const config = { event: "brand.early" }\n');
  await first;
  assert.equal(idx.resolved().events.get("brand.early").subs.length, 1);
  // During a rebuild: the old index stays ready and answers; edits and saves land in the new one.
  const rebuilding = idx.rebuildAll();
  await new Promise((r) => setImmediate(r));
  assert.equal(idx.isReady, true);
  assert.ok(idx.resolved().events.has("brand.created"), "the old index answers");
  idx.update(file, 'export const config = { event: "brand.late" }\n');
  await rebuilding;
  const r = idx.resolved();
  assert.equal(r.events.get("brand.late").subs.length, 1);
  assert.ok(!r.events.has("brand.early"));
  assert.ok(r.events.has("brand.created"));
});
