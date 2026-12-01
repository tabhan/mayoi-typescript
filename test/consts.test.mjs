// Container keys kept in constants: resolve(FOO_MODULE) with the constant imported from another file or workspace package.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fixtureCopy } from "./helpers.mjs";
import { suites, def, refs, hover, same } from "./servers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const { extract } = require("../src/server/extract.js");

const STEP = "apps/backend/src/workflows/steps/use-foo.ts";
const MODULE = "apps/backend/src/modules/foo/index.ts";
const KEYS = "packages/shared/src/keys.ts";
const DECOY = "apps/storefront/src/keys.ts";

let root, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);
before(async () => {
  root = fixtureCopy();
  const index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("imports: named, renamed, namespace and default", () => {
  const f = extract('import a, { B, C as D, type E } from "./x"\nimport * as ns from "@s/p"\nimport type { F } from "../f"\nimport "side-effect"\n', { file: "/p/src/a.ts", project: true });
  assert.deepEqual(f.imports, { a: { spec: "./x", name: "default" }, B: { spec: "./x", name: "B" }, D: { spec: "./x", name: "C" }, E: { spec: "./x", name: "E" },
    ns: { spec: "@s/p", name: "*" }, F: { spec: "../f", name: "F" } });
});

test("a constant is found through the import: a workspace package (and its barrel), a renamed import, a namespace; not through a bare name", () => {
  const foo = R.keys.get("foo");
  assert.deepEqual(foo.modules.map(rel), [MODULE + ":5"], "Module(FOO_MODULE) with the constant of @fx/shared, not the same name of the storefront");
  assert.deepEqual(foo.uses.map(rel), [STEP + ":7", STEP + ":8"], "resolve(FOO_MODULE) and resolve(keys.FOO_MODULE)");
  assert.ok(!R.keys.has("storefront-foo"), "the same name in another package is another key");
  assert.deepEqual(R.keys.get("brand").uses.map(rel).filter((x) => x.startsWith(STEP)), [STEP + ":9"], "BRAND_MODULE as BM");
  assert.ok(!R.keys.has("elsewhere-key"), "resolve(name) where name is a parameter, though another package has a constant of that name");
  assert.equal(R.lookupConst("FOO_MODULE", join(root, STEP)).file, join(root, KEYS));
  assert.equal(R.lookupConst("FOO_MODULE", join(root, DECOY)).file, join(root, DECOY), "a file's own constant first");
  assert.equal(R.lookupConst("keys.FOO_MODULE", join(root, STEP)).file, join(root, KEYS));
});

suites("Container key constants", { open: [[STEP, "typescript"], [MODULE, "typescript"]] }, (get) => {
  test("definition: from the constant in resolve() to the module, then the constant itself", async () => {
    const { c } = get();
    assert.deepEqual(await def(c, STEP, "container.resolve(FOO_MODULE)", 20), [MODULE + ":5", KEYS + ":1"]);
    assert.deepEqual(await def(c, STEP, "container.resolve(keys.FOO_MODULE)", 27), [MODULE + ":5", KEYS + ":1"], "on the key of a namespace");
    assert.deepEqual(await def(c, STEP, "container.resolve(BM)", 19), ["apps/backend/src/modules/brand/index.ts:5", "apps/backend/src/lib/events.ts:6"]);
  });

  test("hover and references work from the constant too", async () => {
    const { c, up } = get();
    const h = await hover(c, STEP, "container.resolve(FOO_MODULE)", 20);
    assert.match(h, /Container key\*\* `foo`\n\nModule service `FooService` in `apps\/backend\/src\/modules\/foo\/index\.ts:5`/);
    assert.match(h, /Resolved 2 times/);
    same(up, await refs(c, STEP, "container.resolve(FOO_MODULE)", 20), [STEP + ":7", STEP + ":8"]);
  });

  test("a variable in resolve() is none of ours", async () => {
    const { c, up } = get();
    assert.ok(!/Container key/.test(await hover(c, STEP, "container.resolve(name)", 20)));
    if (!up) assert.deepEqual(await def(c, STEP, "container.resolve(name)", 20), []);
  });
});
