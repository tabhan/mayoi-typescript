// Warnings: an event nobody emits, a widget zone that does not exist, a workflow hook that is not declared, an API URL
// without a route. Where the index cannot be sure there is none.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fixtureCopy, runServerResolver } from "./helpers.mjs";
import { installed } from "./servers.mjs";
import { Client } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const { diagnosticsFor, allDiagnostics } = require("../src/server/diagnostics.js");

const SUB = "apps/backend/src/subscribers/brand-typo.ts";
const WIDGET = "apps/backend/src/admin/widgets/bad-zone.tsx";
const HOOKS = "apps/backend/src/workflows/hooks/typo.ts";
const CLIENT = "apps/backend/src/lib/client.ts";
const MW = "apps/backend/src/api/admin/middlewares.ts";

const FILES = {
  [SUB]: `export default async function brandTypoHandler() {}

export const config = {
  event: ["brand.craeted", "brand.created", "brand.restored", "payment.mystery", "product.mystery"],
}
`,
  [WIDGET]: `import { defineWidgetConfig } from "@medusajs/admin-sdk"

export const config = defineWidgetConfig({
  zone: ["product.details.after", "product.nowhere.after"],
})
`,
  [HOOKS]: `import { createBrandWorkflow } from "../create-brand"
import { createProductsWorkflow as other } from "@medusajs/medusa/core-flows"

createBrandWorkflow.hooks.brandCreatd(async () => {})
createBrandWorkflow.hooks.brandCreated(async () => {})
other.hooks.noSuchHook(async () => {})
`,
  [CLIENT]: `export const calls = async (sdk: any, id: string) => {
  await sdk.client.fetch("/admin/nothing/here")
  await sdk.client.fetch("/store/custom")
  await sdk.client.fetch(\`/admin/products/\${id}\`)
  await sdk.client.fetch("/store/products?limit=1")
  const unrelated = "/admin/just-a-string"
  return unrelated
}
`,
  [MW]: `import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    { matcher: "/admin/ghost*", middlewares: [] },
    { matcher: "/admin", middlewares: [] },
  ],
})
`,
};

export function addCases(root) {
  for (const [f, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
}

const brief = (root, list) => list.map((d) => [d.file ? d.file.replace(root + "/", "") : "", d.range.start.line + 1, d.code.replace("tabhan-typescript.", ""), d.severity]);

test("the four kinds of warning, each with its place, and nothing for what is fine", async () => {
  const root = fixtureCopy();
  addCases(root);
  const index = new Index(root);
  await index.build();
  const R = index.resolved();
  const got = brief(root, allDiagnostics(R, index));
  assert.deepEqual(got.sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)), [
    [HOOKS, 4, "hook", 2],
    [SUB, 4, "event", 2],
    [WIDGET, 4, "zone", 2],
    [CLIENT, 2, "route", 2],
    [MW, 5, "route", 2],
  ].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)));
  const msgs = Object.fromEntries(allDiagnostics(R, index).map((d) => [d.code.replace("tabhan-typescript.", ""), d.message]));
  assert.equal(msgs.event, 'Medusa: no event constant or emitter declares "brand.craeted"');
  assert.equal(msgs.zone, 'Medusa: "product.nowhere.after" is not a widget zone of this Medusa version');
  assert.match(msgs.hook, /workflow "create-brand" has no hook "brandCreatd" \(it has brandCreated\)/);
  const range = diagnosticsFor(R, index, join(root, SUB))[0].range;
  assert.deepEqual(range, { start: { line: 3, character: 11 }, end: { line: 3, character: 24 } }, "the string, without the quotes");
});

test("no warning when unsure: framework namespaces and shapes, constants, other workflows, plain strings, matchers that cover routes", async () => {
  const root = fixtureCopy();
  addCases(root);
  const index = new Index(root);
  await index.build();
  const R = index.resolved();
  const at = (f) => diagnosticsFor(R, index, join(root, f)).map((d) => d.message);
  assert.equal(at(SUB).length, 1, "brand.created is declared, brand.restored has the framework's shape, payment and product are framework namespaces");
  assert.ok(!at(SUB).some((m) => /payment|restored|created"/.test(m)));
  assert.equal(at(HOOKS).length, 1, "the alias of a framework workflow is not a workflow of the project");
  assert.equal(at(CLIENT).length, 1, "known routes, a template with a parameter, a query, a string that is no call");
  assert.equal(at(MW).length, 1, "/admin covers the routes below it");
  // The existing files: the typed subscribers, widgets and routes of the fixture have no warnings.
  assert.deepEqual(allDiagnostics(R, index).filter((d) => /product-created|brand-created|product-brand|order-multi/.test(d.file)), []);
  // An event that something emits, even through a string, is fine.
  index.update(join(root, SUB), 'export const config = { event: "brand.fetched" }\n');
  assert.deepEqual(at(SUB), [], "brand.fetched is emitted by a route");
});

test("a project with no framework routes in node_modules gets no URL warnings", async () => {
  const root = fixtureCopy();
  addCases(root);
  const idx = new Index(root);
  await idx.build();
  const R = idx.resolved();
  for (const r of R.routes) if (r.core) r.core = false;
  assert.deepEqual(diagnosticsFor(R, idx, join(root, CLIENT)), []);
});

test("diagnostics follow the edits of an open file", async () => {
  const root = fixtureCopy();
  addCases(root);
  const idx = new Index(root);
  await idx.build();
  idx.update(join(root, SUB), 'export const config = { event: "brand.craeted" }\n');
  assert.equal(diagnosticsFor(idx.resolved(), idx, join(root, SUB)).length, 1);
  idx.update(join(root, SUB), 'export const config = { event: "brand.created" }\n');
  assert.equal(diagnosticsFor(idx.resolved(), idx, join(root, SUB)).length, 0);
});

// Over stdio: published as the files open, and merged with typescript-language-server's own.
const published = (c, rel, pred) => c.waitNote((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === c.uri(rel) && pred(m.params.diagnostics), 20000);

describe("published over stdio", () => {
  test("on its own: the warnings of an opened file, then none once fixed", async () => {
    const root = fixtureCopy();
    addCases(root);
    const c = new Client(runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls" }), root);
    try {
      await c.initialize();
      c.open(SUB, "typescript");
      const m = await published(c, SUB, (d) => d.length === 1);
      assert.equal(m.params.diagnostics[0].severity, 2);
      assert.equal(m.params.diagnostics[0].source, "tabhan-typescript");
      assert.match(m.params.diagnostics[0].message, /^Medusa: no event constant or emitter declares "brand\.craeted"/);
      c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(SUB), version: 2 }, contentChanges: [{ text: 'export const config = { event: "brand.created" }\n' }] } });
      await published(c, SUB, (d) => d.length === 0);
      c.open(WIDGET, "typescriptreact");
      await published(c, WIDGET, (d) => d.length === 1 && /product\.nowhere\.after/.test(d[0].message));
    } finally { c.kill(); }
  });

  test("the diagnostics setting off: nothing is published", async () => {
    const root = fixtureCopy();
    addCases(root);
    const launch = runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls", diagnostics: false });
    assert.equal(launch.env.TABHAN_TS_DIAGNOSTICS, "0");
    const c = new Client(launch, root);
    try {
      await c.initialize();
      c.open(SUB, "typescript");
      await new Promise((r) => setTimeout(r, 1800));
      assert.deepEqual(c.notes.filter((m) => m.method === "textDocument/publishDiagnostics"), []);
    } finally { c.kill(); }
    assert.equal(runServerResolver("tabhan-typescript.typescript", root, { path: "no-such-tsls" }).env.TABHAN_TS_DIAGNOSTICS, undefined);
  });

  test("in front of typescript-language-server: its diagnostics and ours arrive as one list", { skip: installed ? false : "typescript-language-server is not installed" }, async () => {
    const root = fixtureCopy();
    addCases(root);
    const text = FILES[SUB] + "const wrong: number = \"text\"\n";
    writeFileSync(join(root, SUB), text);
    const c = new Client(runServerResolver("tabhan-typescript.typescript", root), root);
    try {
      await c.initialize();
      c.open(SUB, "typescript", text);
      const m = await published(c, SUB, (d) => d.some((x) => x.source === "tabhan-typescript") && d.some((x) => x.source !== "tabhan-typescript"));
      const [ts] = m.params.diagnostics.filter((x) => x.source !== "tabhan-typescript");
      assert.match(ts.message, /string/);
      assert.equal(m.params.diagnostics.filter((x) => x.source === "tabhan-typescript").length, 1);
      // Fixing the type error leaves ours.
      c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(SUB), version: 2 }, contentChanges: [{ text: FILES[SUB] }] } });
      await published(c, SUB, (d) => d.length === 1 && d[0].source === "tabhan-typescript");
    } finally { c.kill(); }
  });
});
