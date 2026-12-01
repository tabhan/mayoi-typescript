// playwright-bdd steps: definitions in *.steps.ts, their matching against feature lines, and the answers in both files.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fixtureCopy } from "./helpers.mjs";
import { suites, def, refs, hover, same } from "./servers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const { extract } = require("../src/server/extract.js");
const { expression, matchSteps, usesOf } = require("../src/server/steps.js");

const STEPS = "packages/e2e/src/steps/common.steps.ts";
const FEATURE = "packages/e2e/features/pages.feature";

let root, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);
before(async () => {
  root = fixtureCopy();
  const index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("cucumber expressions as regular expressions", () => {
  const m = (pattern, text) => new RegExp(expression(pattern).re).test(text);
  assert.ok(m("a signed-in {word}", "a signed-in admin"));
  assert.ok(!m("a signed-in {word}", "a signed-in two words"));
  assert.ok(m("the shop has {int} item(s)", "the shop has 3 items") && m("the shop has {int} item(s)", "the shop has -1 item"));
  assert.ok(!m("the shop has {int} item(s)", "the shop has many items"));
  assert.ok(m("it shows {string}", 'it shows "a b"') && m("it shows {string}", "it shows 'a b'") && !m("it shows {string}", "it shows a b"));
  assert.ok(m("it costs {float} euro", "it costs 1.5 euro") && m("it costs {float} euro", "it costs 2 euro"));
  assert.ok(m("any {} thing", "any odd thing"));
  assert.ok(m("he clicks save/apply", "he clicks apply") && m("he clicks save/apply", "he clicks save") && !m("he clicks save/apply", "he clicks save/apply"));
  assert.ok(m("a (very) big step", "a  big step") && m("a (very) big step", "a very big step") && !m("a (very) big step", "a big step"), "the space around an optional text stays");
  assert.ok(m("a \\{literal\\} brace", "a {literal} brace") && m("costs $5 (a lot)?", "costs $5 (a lot)?") === false);
  assert.ok(m("a path a.b and c+d", "a path a.b and c+d") && !m("a path a.b", "a path aXb"), "regular expression characters are plain text");
});

test("definitions: strings and regular expressions in *.steps.ts and steps folders, not in comments or other files", () => {
  assert.deepEqual(R.stepDefs.map((d) => [d.kw, d.regex, d.text, rel(d)]), [
    ["Given", false, "a signed-in {word}", STEPS + ":3"],
    ["Given", false, "the shop has {int} item(s)", STEPS + ":4"],
    ["When", true, "^the user opens the (list|detail) page$", STEPS + ":5"],
    ["When", false, "the user clicks save/apply", STEPS + ":6"],
    ["Then", false, "the page shows {string}", STEPS + ":7"],
    ["Then", false, "the page is empty", STEPS + ":8"],
    ["Step", false, "an unused step", "packages/e2e/src/steps/unused.steps.ts:3"],
  ]);
  const f = (text, file) => extract(text, { file, project: true }).stepDefs.map((d) => d.text);
  assert.deepEqual(f('Given("x", () => {})', "/p/src/a.ts"), [], "an ordinary file");
  assert.deepEqual(f('Given("x", () => {})\nbdd.When(`y`, () => {})\nThen(`z ${1}`, () => {})', "/p/src/a.steps.ts"), ["x", "y"]);
  assert.deepEqual(f('Given("it says \\"hi\\"", () => {})', "/p/src/steps/a.ts"), ['it says "hi"']);
  assert.deepEqual(f('When(/^a [/\\]x]+ b$/i, () => {})', "/p/src/a.steps.ts"), ["^a [/\\]x]+ b$"]);
});

test("feature lines: steps with any keyword; not comments, doc strings or scenarios", () => {
  assert.deepEqual(R.featureSteps.map((s) => [s.kw, s.text, s.line + 1]), [
    ["Given", "a signed-in admin", 4], ["And", "the shop has 3 items", 5], ["When", "the user opens the list page", 6],
    ["Then", 'the page shows "Hello"', 7], ["And", "the page is empty", 8], ["But", "a step nobody defined", 9],
    ["Given", "a signed-in <role>", 12], ["Then", 'the page shows "<text>"', 13], ["When", "the user clicks apply", 20], ["Then", "the page is empty", 24],
  ]);
  assert.deepEqual([R.counts.testStep, R.counts.featureStep], [7, 10]);
});

test("matching: a line finds its definitions; an outline's placeholders stand for values; no match, no answer", () => {
  const m = (t) => matchSteps(R, t).map((d) => d.text);
  assert.deepEqual(m("a signed-in admin"), ["a signed-in {word}"]);
  assert.deepEqual(m("a signed-in <role>"), ["a signed-in {word}"]);
  assert.deepEqual(m('the page shows "<text>"'), ["the page shows {string}"]);
  assert.deepEqual(m("the shop has <n> items"), ["the shop has {int} item(s)"]);
  assert.deepEqual(m("the user opens the detail page"), ["^the user opens the (list|detail) page$"]);
  assert.deepEqual(m("the user clicks apply"), ["the user clicks save/apply"]);
  assert.deepEqual(m("a step nobody defined"), []);
  const empty = R.stepDefs.find((d) => d.text === "the page is empty");
  assert.deepEqual(usesOf(R, empty).map((s) => s.line + 1), [8, 24]);
  assert.deepEqual(usesOf(R, R.stepDefs.find((d) => d.text === "an unused step")), []);
});

test("a feature file edit updates the index; a file outside the packages with features is not read", async () => {
  const idx = new Index(fixtureCopy());
  await idx.build();
  const file = idx.root + "/packages/e2e/features/pages.feature";
  idx.update(file, "Feature: x\n  Scenario: y\n    Given a signed-in nobody\n");
  assert.equal(idx.resolved().featureSteps.length, 1);
  idx.update(idx.root + "/apps/web/stray.feature", "Feature: x\n  Scenario: y\n    Given a signed-in nobody\n");
  assert.equal(idx.resolved().featureSteps.length, 1, "stray.feature is in no package with playwright-bdd");
});

suites("Steps", { open: [[STEPS, "typescript"], [FEATURE, "gherkin"]] }, (get) => {
  test("definition: from a feature line to its step definitions", async () => {
    const { c } = get();
    assert.deepEqual(await def(c, FEATURE, "Given a signed-in admin", 8), [STEPS + ":3"]);
    assert.deepEqual(await def(c, FEATURE, "the user opens the list page", 1), [STEPS + ":5"], "a regular expression");
    assert.deepEqual(await def(c, FEATURE, 'And the shop has 3 items', 1), [STEPS + ":4"]);
    assert.deepEqual(await def(c, FEATURE, "Given a signed-in <role>", 5), [STEPS + ":3"], "in an outline");
    assert.deepEqual(await def(c, FEATURE, "But a step nobody defined", 1), [], "no definition");
    assert.deepEqual(await def(c, FEATURE, "Feature: Pages", 3), [], "not a step");
    assert.deepEqual(await def(c, FEATURE, "Given this is not a step", 3), [], "inside a doc string");
  });

  test("references: from a definition (string or regular expression) to its feature lines, and from a feature line to the lines that share its definition", async () => {
    const { c } = get();
    const { up } = get();
    same(up, await refs(c, STEPS, '"the page is empty"', 3), [FEATURE + ":8", FEATURE + ":24"]);
    same(up, await refs(c, STEPS, "/^the user opens", 3), [FEATURE + ":6"]);
    assert.deepEqual(await refs(c, FEATURE, "And the page is empty", 6), [FEATURE + ":8", FEATURE + ":24"]);
  });

  test("hover: the definitions of a line, the uses of a definition", async () => {
    const { c } = get();
    assert.match(await hover(c, FEATURE, "Then the page shows", 8), /Step definition\*\*\n\n- `Then "the page shows \{string\}"` in `packages\/e2e\/src\/steps\/common\.steps\.ts:7`/);
    const h = await hover(c, STEPS, '"the page is empty"', 3);
    assert.match(h, /Step definition\*\* `Then "the page is empty"`\n\n2 feature lines use it/);
    assert.match(h, /pages\.feature:24/);
    assert.equal(await hover(c, FEATURE, "But a step nobody defined", 3), "", "nothing to say about a line no definition matches");
  });

  test("requests the server does not answer for a feature file get an empty answer, not an error", async () => {
    const { c } = get();
    if (!get().up) return; // on its own, the server advertises only definition, hover and references
    const r = await c.request("textDocument/completion", { ...c.at(FEATURE, "Given a signed-in admin", 8), context: { triggerKind: 1 } });
    assert.ok(r === null || r === undefined || (Array.isArray(r) ? r.length === 0 : !r.items || r.items.length === 0));
    // And the typed files still work after all that.
    assert.deepEqual(await def(c, FEATURE, "Then the page is empty", 8), [STEPS + ":8"]);
  });
});

test("regular expression definitions: the literal prefix never hides a match", () => {
  const R = { stepDefs: [
    { text: "^I have \\d+ items$", regex: true },
    { text: "^I like it$", regex: true, flags: "i" },
    { text: "^colou?r$", regex: true },
    { text: "^foo$|^bar$", regex: true },
  ] };
  const hit = (t) => matchSteps(R, t).map((d) => d.text);
  assert.deepEqual(hit("I have 3 items"), ["^I have \\d+ items$"]);
  assert.deepEqual(hit("I LIKE it"), ["^I like it$"]);
  assert.deepEqual(hit("color"), ["^colou?r$"]);
  assert.deepEqual(hit("bar"), ["^foo$|^bar$"]);
  assert.deepEqual(hit("nothing"), []);
});

test("a long line of unclosed regular expressions lexes in linear time", () => {
  const { lex } = require("../src/server/lex.js");
  const t = Date.now();
  lex("Given('a')\n" + "x=/[".repeat(30000));
  assert.ok(Date.now() - t < 2000, "took " + (Date.now() - t) + " ms");
});
