// playwright-bdd in the layouts of Oro and Symfony projects: the e2e folders of bundles (Tests/E2e/{Features,Steps}),
// the harness bundle's Resources/e2e, and the globs of the playwright config's defineBddConfig, with no package.json
// that names playwright-bdd. Behat's features, node_modules, vendor and hidden folders stay out.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fixtureCopy } from "./helpers.mjs";
import { suites, def, refs, hover, same } from "./servers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const bdd = require("../src/server/bdd.js");
const { matchSteps } = require("../src/server/steps.js");

const SHOP = "src/Acme/ShopBundle/Tests/E2e/";
const CART = SHOP + "Steps/cart.steps.ts", UNUSED = SHOP + "Steps/unused.steps.ts";
const SHARED = "src/Acme/HarnessBundle/Resources/e2e/support/steps/shared.steps.ts";
const ODD = "lib/odd/custom.ts", MORE = "extra/more.feature";
const FEATURE = SHOP + "Features/cart.feature", GRID = SHOP + "Features/admin/grid.feature";

let root, index, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);
before(async () => {
  root = fixtureCopy("oro-bdd");
  index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("files: e2e folders of bundles and of the harness; not Behat features, node_modules, hidden folders or vendor", () => {
  const f = new bdd.Found("/p");
  const e = (file) => f.own("/p/" + file);
  assert.ok(e("src/A/B/Tests/E2e/Features/x.feature") && e("src/A/B/Tests/E2e/Steps/x.ts") && e("src/A/B/Tests/E2e/Steps/sub/helper.ts"));
  assert.ok(e("src/A/B/Resources/e2e/support/steps/x.steps.ts") && e("e2e/a/b.feature") && e("tests/e2e/x.steps.js") && e("e2e/x.steps.mts"));
  assert.ok(!e("src/A/B/Tests/Behat/Features/x.feature") && !e("src/A/B/Tests/E2e/Features/x.ts") && !e("src/A/B/Tests/E2e/Steps/x.d.ts"));
  assert.ok(!e("src/A/B/Resources/e2e/node_modules/p/x.steps.ts") && !e("vendor/o/B/Tests/E2e/Steps/x.ts") && !e(".claude/worktrees/o/src/A/Tests/E2e/Features/x.feature"));
  assert.ok(!e("var/cache/e2e/x.steps.ts") && !e("public/bundles/a/e2e/x.steps.ts"));
  assert.ok(!f.own("/elsewhere/src/Tests/E2e/Steps/x.ts"));
});

test("the config's globs: plain strings and strings inside a helper call; not template strings", () => {
  const g = bdd.configGlobs(`const t = defineBddConfig({\n  features: [fromRoot('a/**/*.feature'), './b/*.feature'],\n  steps: ["s/**/*.ts", \`\${R}/x/*.ts\`, path.join(R, 'u/*.ts')],\n});\nconst steps = 'zzz/*.ts';`);
  assert.deepEqual(g, { features: ["a/**/*.feature", "./b/*.feature"], steps: ["s/**/*.ts", "u/*.ts"] });
  assert.deepEqual(bdd.configGlobs("export default defineConfig({ features: 'a/*.feature' })"), { features: [], steps: [] });
  assert.ok(bdd.globRegex("/p/a/**/*.feature").test("/p/a/x/y/z.feature") && bdd.globRegex("/p/a/**/*.feature").test("/p/a/z.feature"));
  assert.ok(!bdd.globRegex("/p/a/*/z.feature").test("/p/a/x/y/z.feature") && bdd.globRegex("/p/{a,b}/z.*").test("/p/b/z.ts"));
  assert.equal(bdd.globBase("src/Acme/*/Tests/**/*.feature"), "src/Acme");
});

test("the index holds the bundles' definitions and feature lines, from the convention and from the config", () => {
  assert.deepEqual([...new Set(R.stepDefs.map((d) => rel(d).replace(/:\d+$/, "")))].sort(), [CART, SHARED, UNUSED, ODD].sort());
  assert.ok(!R.stepDefs.some((d) => /node_modules|helpers\.ts|vendor/.test(d.file)));
  const lines = new Set(R.featureSteps.map((s) => rel(s).replace(/:\d+$/, "")));
  assert.deepEqual([...lines].sort(), [FEATURE, GRID, MORE].sort(), "no Behat, no worktree copy");
  assert.equal(R.counts.testStep, R.stepDefs.length);
  assert.deepEqual(index.bdd.configs.map((c) => c.replace(root + "/", "")), ["src/Acme/HarnessBundle/Resources/e2e/playwright.config.ts"]);
});

test("matching across files: a harness step and the config's odd step are found", () => {
  const m = (t) => matchSteps(R, t).map((d) => rel(d));
  assert.deepEqual(m("the admin is logged in"), [SHARED + ":3"]);
  assert.deepEqual(m("the odd step works"), [ODD + ":3"]);
  assert.deepEqual(m("a signed-in buyer"), [CART + ":7"]);
  assert.deepEqual(m("I should see \"Saved\" flash message"), [SHARED + ":4"]);
});

test("feature prose below Feature: is no step", () => {
  const { extract } = require("../src/server/extract.js");
  const f = extract("Feature: x\n  When I duplicate a product, this is prose.\n  Then so is this\n\n  Scenario: s\n    Given real\n", { file: "/p/a.feature", feature: true });
  assert.deepEqual(f.featureSteps.map((s) => s.text), ["real"]);
});

suites("Oro layout steps", { fixture: "oro-bdd", open: [[FEATURE, "gherkin"], [GRID, "gherkin"], [MORE, "gherkin"], [CART, "typescript"]] }, (get) => {
  test("a feature line opens its definition, in a bundle, in the harness and by the config's glob", async () => {
    const { c } = get();
    assert.deepEqual(await def(c, FEATURE, "a signed-in buyer", 3), [CART + ":7"]);
    assert.deepEqual(await def(c, FEATURE, "the admin is logged in", 3), [SHARED + ":3"]);
    assert.deepEqual(await def(c, GRID, "I should see", 3), [SHARED + ":4"]);
    assert.deepEqual(await def(c, MORE, "the odd step works", 3), [ODD + ":3"]);
    assert.deepEqual(await def(c, FEATURE, "a step nobody defined", 3), []);
  });

  test("a definition lists the feature lines that use it; hover counts them", async () => {
    const { c, up } = get();
    same(up, await refs(c, CART, "'the page is empty'", 3), [FEATURE + ":13", FEATURE + ":34", GRID + ":10"].filter((x) => x), "uses");
    assert.match(await hover(c, FEATURE, "a signed-in buyer", 3), /^\*\*Step definition\*\*/);
  });

  test("a steps file written after the start joins on save", async () => {
    const { c, root: r } = get();
    const file = SHOP + "Steps/late/new.steps.ts";
    mkdirSync(dirname(join(r, file)), { recursive: true });
    writeFileSync(join(r, file), "import { Given } from '@e2e/bdd';\nGiven('a late step', async () => {});\n");
    writeFileSync(join(r, SHOP + "Features/late.feature"), "Feature: Late\n  Scenario: s\n    Given a late step\n");
    c.open(SHOP + "Features/late.feature", "gherkin");
    c.send({ method: "textDocument/didSave", params: { textDocument: { uri: c.uri(file) } } });
    c.send({ method: "textDocument/didSave", params: { textDocument: { uri: c.uri(SHOP + "Features/late.feature") } } });
    let got = [];
    for (let i = 0; i < 30 && !got.length; i++) {
      await new Promise((x) => setTimeout(x, 200));
      got = await def(c, SHOP + "Features/late.feature", "a late step", 3);
    }
    assert.deepEqual(got, [file + ":2"]);
  });
});
