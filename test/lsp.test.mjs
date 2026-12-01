// The real server over stdio with a plain client, against the fixture project: on its own (no typescript-language-server
// found) and, when that program is installed, as the proxy in front of it. Both answer the same Medusa names.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fixtureCopy, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const installed = spawnSync("sh", ["-c", "command -v typescript-language-server"]).status === 0;
const SUB = "apps/backend/src/subscribers/brand-created.ts";
const PCREATED = "apps/backend/src/subscribers/product-created.ts";
const FLOW = "apps/backend/src/workflows/create-brand.ts";
const HOOK = "apps/backend/src/workflows/hooks/brand-created.ts";
const PHOOK = "apps/backend/src/workflows/hooks/products-created.ts";
const STEP = "apps/backend/src/workflows/steps/create-brand-step.ts";
const ROUTE = "apps/backend/src/api/store/custom/route.ts";
const BRANDS = "apps/backend/src/api/admin/brands/route.ts";
const MW = "apps/backend/src/api/middlewares.ts";
const DATA = "apps/storefront/src/lib/data.ts";
const WIDGET = "apps/backend/src/admin/widgets/product-brand.tsx";
const def = (c, rel, needle, off) => c.request("textDocument/definition", c.at(rel, needle, off)).then((r) => places(c.root, r));
const refs = (c, rel, needle, off) => c.request("textDocument/references", { ...c.at(rel, needle, off), context: { includeDeclaration: true } }).then((r) => places(c.root, r));
const hover = (c, rel, needle, off) => c.request("textDocument/hover", c.at(rel, needle, off)).then((h) => (h && h.contents && h.contents.value) || "");

// Own answers must be exactly these; in front of typescript-language-server its own references (the string itself, a
// variable of the same name) may come with them.
const same = (up, actual, expected, msg) => {
  if (up) { for (const e of expected) assert.ok(actual.includes(e), (msg || "") + " " + e + " in " + actual.join(", ")); }
  else assert.deepEqual([...actual].sort(), [...expected].sort(), msg);
};

for (const [label, withUpstream] of [["on its own", false], ["in front of typescript-language-server", true]]) {
  describe(label, { skip: withUpstream && !installed ? "typescript-language-server is not installed" : false }, () => {
    let root, c;
    before(async () => {
      root = fixtureCopy();
      const launch = runServerResolver("tabhan-typescript.typescript", root, withUpstream ? {} : { path: "no-such-tsls" });
      assert.equal(!!launch.env.TABHAN_TS_UPSTREAM, withUpstream);
      c = new Client(launch, root);
      await c.initialize();
      for (const f of [SUB, PCREATED, FLOW, HOOK, PHOOK, STEP, ROUTE, BRANDS, MW, DATA]) c.open(f, "typescript");
      c.open(WIDGET, "typescriptreact");
    });
    after(() => c?.kill());

    test("events: a constant, a string, a framework constant", async () => {
      assert.deepEqual(await def(c, SUB, "BrandEvents.CREATED", 14), ["apps/backend/src/lib/events.ts:2", FLOW + ":14"]);
      assert.deepEqual(await def(c, SUB, "BrandEvents.CREATED", 3), ["apps/backend/src/lib/events.ts:2", FLOW + ":14"], "on the object name too");
      assert.deepEqual(await def(c, SUB, '"brand.audited"', 3), [FLOW + ":15"]);
      assert.deepEqual(await def(c, PCREATED, "ProductEvents.PRODUCT_CREATED", 16), ["node_modules/@medusajs/utils/dist/product/events.js:10"]);
      assert.deepEqual(await def(c, FLOW, "BrandEvents.CREATED", 14), ["apps/backend/src/lib/events.ts:2", FLOW + ":14"]);
    });

    test("events: references list subscribers and emitters; hover shows the counts", async () => {
      same(withUpstream, await refs(c, SUB, '"brand.audited"', 3), [FLOW + ":15", SUB + ":10"]);
      same(withUpstream, await refs(c, FLOW, '"brand.audited"', 3), [FLOW + ":15", SUB + ":10"]);
      const h = await hover(c, SUB, "BrandEvents.CREATED", 14);
      assert.match(h, /Medusa event\*\* `brand\.created`/);
      assert.match(h, /1 subscriber, 1 emitter/);
      assert.match(h, /`BrandEvents\.CREATED`/);
    });

    test("hooks: from the handler to createHook, and back", async () => {
      assert.deepEqual(await def(c, HOOK, "brandCreated(", 3), [FLOW + ":13"]);
      same(withUpstream, await refs(c, FLOW, '"brandCreated"', 3), [HOOK + ":3"]);
      same(withUpstream, await refs(c, HOOK, "brandCreated(", 3), [HOOK + ":3"]);
      assert.match(await hover(c, HOOK, "brandCreated(", 3), /workflow `create-brand`\n\n1 handler/);
    });

    test("hooks of a framework workflow open the original TypeScript through its source map", async () => {
      assert.deepEqual(await def(c, PHOOK, "productsCreated(", 3), ["node_modules/@medusajs/core-flows/src/product/workflows/create-products.ts:3"]);
    });

    test("workflow and step ids", async () => {
      assert.deepEqual(await def(c, BRANDS, '"create-brand"', 3), [FLOW + ":9"]);
      same(withUpstream, await refs(c, FLOW, '"create-brand"', 3), [BRANDS + ":5"]);
      assert.match(await hover(c, STEP, '"create-brand-step"', 3), /Medusa step\*\* `create-brand-step`/);
    });

    test("routes: URL strings and templates open the route files, core routes too", async () => {
      assert.deepEqual(await def(c, DATA, "`/store/custom/${id}`", 3), ["apps/backend/src/api/store/custom/[id]/route.ts:1"]);
      assert.deepEqual(await def(c, DATA, '"/store/custom"', 3), [ROUTE + ":4"]);
      assert.deepEqual(await def(c, DATA, '"/store/products"', 3), ["node_modules/@medusajs/medusa/dist/api/store/products/route.js:4"]);
      assert.deepEqual(await def(c, MW, '"/store/custom*"', 3), [ROUTE + ":4", "apps/backend/src/api/store/custom/[id]/route.ts:1"]);
      assert.deepEqual(await def(c, MW, '"/admin/brands"', 3), [BRANDS + ":3"]);
    });

    test("routes: hover on the exported method, references from the URL strings", async () => {
      const h = await hover(c, ROUTE, "export const GET", 14);
      assert.match(h, /`GET, POST \/store\/custom`/);
      same(withUpstream, await refs(c, ROUTE, "export const GET", 14), [DATA + ":4", MW + ":5"]);
      assert.match(await hover(c, DATA, '"/store/custom"', 3), /`GET, POST \/store\/custom` in `apps\/backend\/src\/api\/store\/custom\/route\.ts:4`/);
    });

    test("container keys: a string, Modules.X and ContainerRegistrationKeys", async () => {
      assert.deepEqual(await def(c, STEP, '"brand"', 3), ["apps/backend/src/modules/brand/index.ts:5"]);
      assert.deepEqual(await def(c, SUB, '"query"', 3), ["node_modules/@medusajs/utils/dist/common/container.js:3"]);
      assert.deepEqual(await def(c, ROUTE, "Modules.PRODUCT", 9), ["node_modules/@medusajs/product/dist/index.js:2"]);
      same(withUpstream, await refs(c, STEP, '"brand"', 3), [STEP + ":6", "apps/backend/src/workflows/steps/use-foo.ts:9"], "an imported constant under another name counts too");
      assert.match(await hover(c, STEP, '"brand"', 3), /Module service `BrandModuleService`/);
    });

    test("admin widget zones: hover, definition in the admin package, references from the widgets", async () => {
      assert.match(await hover(c, WIDGET, '"product.details.after"', 3), /Injects a widget into the product details page, after the main content\./);
      assert.deepEqual(await def(c, WIDGET, '"product.details.after"', 3), ["node_modules/@medusajs/admin-shared/dist/index.js:11"]);
      same(withUpstream, await refs(c, WIDGET, '"product.details.after"', 3), ["apps/backend/src/admin/widgets/order-multi.tsx:4", "apps/backend/src/admin/widgets/product-brand.tsx:6"]);
    });

    test("an edit shows in the answers once the typing pauses", async () => {
      const text = readFileSync(join(root, SUB), "utf8").replace('"brand.audited"', '"brand.reviewed"');
      c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(SUB), version: 2 }, contentChanges: [{ text }] } });
      await new Promise((r) => setTimeout(r, 900));
      const p = { textDocument: { uri: c.uri(SUB) }, position: { line: 9, character: text.split("\n")[9].indexOf("brand.reviewed") + 2 } };
      const r = await c.request("textDocument/references", { ...p, context: { includeDeclaration: true } });
      same(withUpstream, places(root, r), [SUB + ":10"]);
    });

    test("a request on something that is none of ours is answered by the upstream or with nothing", async () => {
      const r = await c.request("textDocument/definition", c.at(SUB, "brandCreatedHandler", 3));
      assert.ok(withUpstream ? places(root, r).includes(SUB + ":4") : (r === null || r.length === 0));
    });
  });
}

test("the server's side files: items.json is written next to the server", async () => {
  const root = fixtureCopy();
  const c = new Client(runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls" }), root);
  try {
    await c.initialize();
    c.open(SUB, "typescript");
    const file = join(root, ".mayoi/tabhan-typescript/items.json");
    for (let i = 0; i < 60 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
    const items = JSON.parse(readFileSync(file, "utf8"));
    assert.ok(items.some((i) => i.kind === "workflow" && i.label === "create-brand" && i.file === "apps/backend/src/workflows/create-brand.ts" && i.line === 8));
    assert.ok(items.some((i) => i.kind === "route" && i.label === "/store/custom/:id" && i.description === "GET"));
    assert.ok(items.some((i) => i.kind === "event" && i.label === "brand.created" && /1 subscriber, 1 emitter/.test(i.description)));
    assert.ok(items.some((i) => i.kind === "hook" && i.label === "create-brand / brandCreated"));
    assert.ok(items.some((i) => i.kind === "module" && i.label === "brand"));
    assert.ok(items.some((i) => i.kind === "zone" && i.label === "product.details.after"));
    assert.ok(items.some((i) => i.kind === "subscriber" && i.label === "brand-created"));
    assert.ok(items.some((i) => i.kind === "link" && i.label === "product - brand"));
    assert.ok(items.some((i) => i.kind === "job" && i.label === "sync-brands"));
    // A framework workflow opens its original TypeScript, where the source map leads to it.
    assert.ok(items.some((i) => i.label === "create-products" && i.file === "node_modules/@medusajs/core-flows/dist/product/workflows/create-products.js"));
    // The storage folder is excluded from Git (here: not a repository, so nothing to add).
  } finally { c.kill(); }
});
