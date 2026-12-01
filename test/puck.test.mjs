// Puck components (config.components, ComponentConfig) and the blocks that name them.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fixtureCopy } from "./helpers.mjs";
import { suites, def, refs, hover, same } from "./servers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const { extract } = require("../src/server/extract.js");

const CONFIG = "apps/web/src/config.tsx";
const SEED = "apps/web/src/seed-pages.ts";

let root, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);
before(async () => {
  root = fixtureCopy();
  const index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("components: keys of config.components with a render, a name kept in a variable, a typed ComponentConfig", () => {
  const c = (n) => R.components.get(n);
  assert.deepEqual(c("Hero").defs.map(rel), [CONFIG + ":13"]);
  assert.deepEqual(c("Banner").defs.map(rel), [CONFIG + ":17"], "an entry that is a variable, in a file of the Puck package");
  assert.deepEqual(c("Fancy").defs.map(rel), [CONFIG + ":18"]);
  assert.deepEqual(c("Card").defs.map((d) => [rel(d), d.typed]), [[CONFIG + ":3", true]]);
  assert.ok(!R.components.has("notAComponent"), "an entry with no render");
  assert.ok(!R.components.has("h1") && !R.components.has("a"), "a components map of another library");
  assert.equal(R.counts.block, 4);
});

test("blocks: { type, props } in either order, and the names of a category's components", () => {
  const uses = (n) => R.components.get(n).uses.map(rel).sort();
  assert.deepEqual(uses("Hero"), [CONFIG + ":11", SEED + ":4"]);
  assert.deepEqual(uses("Banner"), [CONFIG + ":11", SEED + ":5"], "props before type");
  assert.deepEqual(uses("Fancy"), [SEED + ":6"]);
  assert.deepEqual(uses("Card"), []);
  assert.ok(!R.components.has("text") && !R.components.has("Unknown"), "a field type and an unknown block are no components");
});

test("extract: a block needs props next to its type; a components map needs renders", () => {
  const f = extract('const a = { type: "Hero", props: {} }\nconst b = { type: "text", label: "x" }\nconst c = { type: "Hero" }\n', { file: "/p/src/a.ts", project: true });
  assert.deepEqual(f.blocks.map((b) => [b.name, b.line]), [["Hero", 0]]);
  const g = extract('export default { components: { A: { render: () => 1 }, B: { label: "x" }, C: Other } }', { file: "/p/src/a.ts", project: true });
  assert.deepEqual(g.components.map((x) => x.name), ["A"], "C is a name only in a file that uses Puck");
});

suites("Puck", { open: [[SEED, "typescript"], [CONFIG, "typescriptreact"]] }, (get) => {
  test("definition: from a block's type, a category's component and the component's own key", async () => {
    const { c } = get();
    assert.deepEqual(await def(c, SEED, '"Hero"', 3), [CONFIG + ":13"]);
    assert.deepEqual(await def(c, SEED, '"Banner"', 3), [CONFIG + ":17"]);
    assert.deepEqual(await def(c, CONFIG, '"Banner"', 3), [CONFIG + ":17"]);
    assert.deepEqual(await def(c, SEED, '"Unknown"', 3), [], "no such component");
  });

  test("references: the blocks and category entries; hover: definition and use counts", async () => {
    const { c, up } = get();
    same(up, await refs(c, CONFIG, "    Hero: {", 5), [SEED + ":4", CONFIG + ":11"]);
    same(up, await refs(c, SEED, '"Banner"', 3), [SEED + ":5", CONFIG + ":11"]);
    const h = await hover(c, SEED, '"Fancy"', 3);
    assert.match(h, /Puck component\*\* `Fancy`/);
    assert.match(h, /apps\/web\/src\/config\.tsx:18/);
    assert.match(h, /1 block and category entry in the source/);
  });

  test("a field type is none of ours", async () => {
    const { c, up } = get();
    assert.ok(!/Puck/.test(await hover(c, SEED, '"text"', 3)));
    if (!up) assert.deepEqual(await def(c, SEED, '"text"', 3), []);
  });
});
