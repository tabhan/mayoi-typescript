// The Symfony/Oro pack of the JavaScript server: module names as Oro's webpack config resolves them (js.json), routes
// of routing.generate() (routes.json), translation keys of __() (translations.json). The files are what tabhan-oro
// and tabhan-symfony write; a synthetic copy of them is read through TABHAN_TS_FRAMEWORK_DIR.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fixtureCopy, runServerResolver, tempDir } from "./helpers.mjs";
import { Client, places } from "./client.mjs";
import { refs } from "./servers.mjs";

const PUB = "src/Acme/ThemeBundle/Resources/public";
const VIEW = PUB + "/js/app/views/banner-view.js";
const AMD = PUB + "/js/app/modules/legacy-module.js";
const NUM = PUB + "/js/validator/number.js", SETTINGS = PUB + "/js/locale-settings.js";
const BANNER = PUB + "/js/app/components/banner-component.js:1";
const SLIDER = PUB + "/js/lib/slider.js:1";
const HTML = PUB + "/templates/banner.html:1";
const EXTRA = "public/bundles/acmeextra/js/extra.js:1";
const T = "src/Acme/ThemeBundle/Resources/translations/";
const JS = T + "jsmessages.en.yml", MSG = T + "messages.en.yml", VAL = T + "validators.en.yml", FR = T + "jsmessages.fr.yml";

let root, dir, c, plain, none;

const aliases = [
  { name: "acme-slider", target: "acmetheme/js/lib/slider", prefix: false, file: "x.yml", line: 0 },
  { name: "acme-lib", target: "acmetheme/js/lib", prefix: true, file: "x.yml", line: 1 },
  { name: "acme-banner", target: "acmetheme/js/app/components/banner-component", prefix: false, file: "x.yml", line: 2 },
];
const jsJson = (extra = {}) => JSON.stringify({ v: 1, bundles: { acmetheme: join(root, "src/Acme/ThemeBundle") }, publicDir: join(root, "public"), aliases, jsDomains: ["jsmessages", "validators"], ...extra });

function launch(env, rootDir = root) {
  const l = runServerResolver("tabhan-typescript.typescript", rootDir, { path: "no-such-typescript-language-server" });
  l.env = { ...l.env, TABHAN_TS_FRAMEWORK_DIR: env };
  return new Client(l, rootDir);
}

before(async () => {
  root = fixtureCopy("oro-js");
  dir = tempDir("tabhan-fw-");
  writeFileSync(join(dir, "js.json"), jsJson());
  writeFileSync(join(dir, "routes.json"), JSON.stringify([
    { name: "acme_shop_list", path: "/shop", methods: ["GET"], controller: "Acme\\ShopController::list", file: "src/Acme/ShopBundle/Controller/ShopController.php", line: 9 }]));
  writeFileSync(join(dir, "translations.json"), JSON.stringify([
    [JS, "en", "jsmessages", [["acme.trans.js.hello", 2, "Hello"], ["acme.trans.shared.title", 3, "JS title"]]],
    [FR, "fr", "jsmessages", [["acme.trans.shared.title", 3, "Titre JS"]]],
    [MSG, "en", "messages", [["acme.trans.shared.title", 1, "Messages title"], ["acme.trans.only.messages", 4, "Only in messages"]]],
    [VAL, "en", "validators", [["acme.trans.shared.title", 5, "Validator title"]]]]));
  c = launch(dir);
  none = launch(tempDir("tabhan-fw-empty-"));
  const bare = fixtureCopy("oro-js");
  rmSync(join(bare, "composer.json"));
  plain = launch(dir, bare);
  plain.bare = bare;
  for (const x of [c, none, plain]) {
    await x.initialize();
    for (const f of [VIEW, AMD, NUM]) x.open(f, "javascript");
  }
});

after(() => { for (const x of [c, none, plain]) x?.kill(); });

const def = async (x, file, needle, offset = 3) => places(x.root, await x.request("textDocument/definition", x.at(file, needle, offset)));

test("module names: bundle folders, aliases (exact and prefix, chained) and loader prefixes; relative names are Node's", async () => {
  assert.deepEqual(await def(c, VIEW, "'acmetheme/js/app/components/banner-component'"), [BANNER]);
  assert.deepEqual(await def(c, VIEW, "'acme-slider'"), [SLIDER]);
  assert.deepEqual(await def(c, VIEW, "'tpl-loader!acmetheme/templates/banner.html'"), [HTML]);
  assert.deepEqual(await def(c, VIEW, "'./banner-helper'"), [PUB + "/js/app/views/banner-helper.js:1"]);
  assert.deepEqual(await def(c, VIEW, "'acmeextra/js/extra'"), [EXTRA], "no bundle: public/bundles");
  assert.deepEqual(await def(c, VIEW, "'routing'"), []);
  assert.deepEqual(await def(c, AMD, "'acme-lib/slider'"), [SLIDER], "a prefix alias");
  assert.deepEqual(await def(c, AMD, "'text!acmetheme/templates/banner.html'"), [HTML]);
  assert.deepEqual(await def(c, AMD, "'acmetheme/js/missing'"), []);
  assert.deepEqual(await def(c, AMD, "require('acme-banner')", 10), [BANNER]);
  const h = await c.request("textDocument/hover", c.at(VIEW, "'acme-slider'", 3));
  assert.equal(h.contents.value, "**module** `acme-slider` — `" + SLIDER.slice(0, -2) + "`");
});

test("without js.json Oro's names are Node's: not found", async () => {
  assert.deepEqual(await def(none, VIEW, "'acme-slider'"), []);
  assert.deepEqual(await def(none, VIEW, "'acmetheme/js/app/components/banner-component'"), []);
  assert.deepEqual(await def(none, VIEW, "'./banner-helper'"), [PUB + "/js/app/views/banner-helper.js:1"]);
});

test("routing.generate() opens the route; other strings are not guessed", async () => {
  assert.deepEqual(await def(c, VIEW, "'acme_shop_list'"), ["src/Acme/ShopBundle/Controller/ShopController.php:10"]);
  const h = await c.request("textDocument/hover", c.at(VIEW, "'acme_shop_list'", 3));
  assert.equal(h.contents.value, "**route** `acme_shop_list`\n\n`GET /shop`\n\nAcme\\ShopController::list\n\n`src/Acme/ShopBundle/Controller/ShopController.php:10`");
  assert.deepEqual(await def(c, VIEW, "'acme_missing'"), []);
  assert.deepEqual(await def(c, VIEW, "'acme-shop-grid'"), []);
  assert.equal(await c.request("textDocument/hover", c.at(VIEW, "'acme-shop-grid'", 3)), null);
});

test("__('key') and _.__('key'): the definitions of JavaScript's domains, English first; hover lists them", async () => {
  assert.deepEqual(await def(c, VIEW, "__('acme.trans.js.hello')", 6), [JS + ":3"]);
  assert.deepEqual(await def(c, VIEW, "'acme.trans.shared.title'"), [JS + ":4", VAL + ":6", FR + ":4"], "English first, not the messages one");
  assert.deepEqual(await def(c, VIEW, "plain: 'acme.trans.js.hello'", 10), [], "only in a translator call");
  const h = await c.request("textDocument/hover", c.at(VIEW, "'acme.trans.shared.title'", 3));
  assert.equal(h.contents.value, "**translation** `acme.trans.shared.title`\n- `en` jsmessages: “JS title” — `" + JS + ":4`\n"
    + "- `en` validators: “Validator title” — `" + VAL + ":6`\n- `fr` jsmessages: “Titre JS” — `" + FR + ":4`");
});

const FOOT = PUB + "/js/app/views/banner-footer.js";
const SHOP = "src/Acme/ShopBundle/Controller/ShopController.php:10";

test("Find References on a route or key: the definitions and every JavaScript use the index sees", async () => {
  c.open(FOOT, "javascript");
  // From the string of a call, in the file that has it and in the other.
  assert.deepEqual(await refs(c, VIEW, "'acme_shop_list'", 3), [SHOP, FOOT + ":5", VIEW + ":10"], "the definition, then the uses by file (not other.generate)");
  assert.deepEqual(await refs(c, FOOT, '"acme_shop_list"', 3), [SHOP, FOOT + ":5", VIEW + ":10"]);
  assert.deepEqual(await refs(c, VIEW, "'acme_missing'", 3), [FOOT + ":7", VIEW + ":15"], "no definition: the uses");
  assert.deepEqual(await refs(c, VIEW, "__('acme.trans.js.hello')", 6), [JS + ":3", FOOT + ":7", VIEW + ":12"], "_.__ and __, definitions of JS domains");
  assert.deepEqual(await refs(c, VIEW, "'acme.trans.shared.title'", 3), [JS + ":4", VAL + ":6", FR + ":4", FOOT + ":6", VIEW + ":11"]);
  assert.deepEqual(await refs(c, VIEW, "plain: 'acme.trans.js.hello'", 10), [], "a plain string is no use");
  assert.deepEqual(await refs(none, VIEW, "'acme_shop_list'", 3), [FOOT + ":5", VIEW + ":10"], "without routes.json: the uses only");
  assert.deepEqual(await refs(plain, VIEW, "'acme_shop_list'", 3), [], "no composer.json: none of it");
});

test("a call site typed in a new file appears (600 ms after the typing stops) and goes with the file's text", async () => {
  const NEWV = PUB + "/js/app/views/edited.js";
  writeFileSync(join(root, NEWV), "export default {};\n");
  c.open(NEWV, "javascript");
  const edit = (text) => c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(NEWV), version: 2 }, contentChanges: [{ text }] } });
  edit("export default { u: routing.generate('acme_shop_list') };\n");
  let got = [];
  for (let i = 0; i < 30 && !got.includes(NEWV + ":1"); i++) {
    await new Promise((r) => setTimeout(r, 200));
    got = await refs(c, VIEW, "'acme_shop_list'", 3);
  }
  assert.ok(got.includes(NEWV + ":1"), got.join());
  edit("export default {};\n");
  for (let i = 0; i < 30 && got.includes(NEWV + ":1"); i++) {
    await new Promise((r) => setTimeout(r, 200));
    got = await refs(c, VIEW, "'acme_shop_list'", 3);
  }
  assert.ok(!got.includes(NEWV + ":1"));
});

test("malformed translations.json entries are skipped, the good ones still count", async () => {
  const d2 = tempDir("tabhan-fw-bad-");
  writeFileSync(join(d2, "translations.json"), JSON.stringify([
    null, "x", [JS, "en", "jsmessages", null],
    [JS, "en", "jsmessages", [null, [null, 1, "a"], ["", 2, "b"], 7, ["acme.trans.js.hello", 2, "Hello"], ["acme.trans.bad.value", 3, null]]]]));
  const bad = launch(d2);
  try {
    await bad.initialize();
    bad.open(VIEW, "javascript");
    assert.deepEqual(await def(bad, VIEW, "__('acme.trans.js.hello')", 6), [JS + ":3"]);
    assert.deepEqual(await refs(bad, VIEW, "__('acme.trans.js.hello')", 6), [JS + ":3", FOOT + ":7", VIEW + ":12"]);
  } finally { bad.kill(); }
});

test("a project without composer.json gets none of it", async () => {
  assert.deepEqual(await def(plain, VIEW, "'acme_shop_list'"), []);
  assert.deepEqual(await def(plain, VIEW, "__('acme.trans.js.hello')", 6), []);
  assert.deepEqual(await def(plain, VIEW, "'acme-slider'"), []);
});

test("an imported Oro module's name opens its declaration, a member its definition there", async () => {
  assert.deepEqual(await def(c, NUM, "localeSettings.getNumberFormats", 3), [SETTINGS + ":1"], "const localeSettings = {, behind export default");
  assert.deepEqual(await def(c, NUM, "getNumberFormats('decimal')", 3), [SETTINGS + ":3"]);
  assert.deepEqual(await def(c, NUM, "new BannerView", 6), [VIEW + ":9"], "export default {...}");
});

test("the files are read again when they change (checked about once a second)", async () => {
  writeFileSync(join(dir, "js.json"), jsJson({ aliases: aliases.concat([{ name: "acme-new", target: "acmetheme/js/lib/slider", prefix: false, file: "x.yml", line: 3 }]) }));
  const NEW = PUB + "/js/new-module.js";
  writeFileSync(join(root, NEW), "define(['acme-new'], function() {});\n");
  c.open(NEW, "javascript");
  let got = [];
  for (let i = 0; i < 30 && !got.length; i++) {
    await new Promise((r) => setTimeout(r, 200));
    got = await def(c, NEW, "'acme-new'");
  }
  assert.deepEqual(got, [SLIDER]);
  unlinkSync(join(dir, "routes.json"));
  let gone = null;
  for (let i = 0; i < 30 && gone === null; i++) {
    await new Promise((r) => setTimeout(r, 200));
    const r = await def(c, VIEW, "'acme_shop_list'");
    if (!r.length) gone = r;
  }
  assert.deepEqual(gone, [], "a file that went is no data");
});
