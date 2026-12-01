// Payload CMS collections and globals: where they are defined, which strings use them, and the answers over stdio.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureCopy } from "./helpers.mjs";
import { suites, def, refs, hover, same } from "./servers.mjs";

const require = createRequire(import.meta.url);
const { Index, payloadApi } = require("../src/server/index.js");
const { extract } = require("../src/server/extract.js");

const POSTS = "apps/cms/src/collections/posts.ts";
const AUTHORS = "apps/cms/src/collections/authors.ts";
const SITE = "apps/cms/src/globals/site.ts";
const CONFIG = "apps/cms/src/payload.config.ts";
const SEED = "apps/cms/src/seed.ts";

let root, R;
const rel = (l) => l.file.replace(root + "/", "") + ":" + (l.line + 1);
before(async () => {
  root = fixtureCopy();
  const index = new Index(root);
  await index.build();
  R = index.resolved();
});

test("collections: typed constants, wrapped calls, slug constants, array items, factories", () => {
  const c = (slug) => R.collections.get(slug);
  assert.deepEqual(c("posts").defs.map(rel), [POSTS + ":6"]);
  assert.deepEqual([c("posts").kind, c("posts").defs[0].fields, c("posts").defs[0].spread], ["collection", 3, 1], "a spread is not counted as a field");
  assert.deepEqual(c("authors").defs.map(rel), [AUTHORS + ":7"], "slug is a constant of another file, in a wrapped call, in a function that returns the config");
  assert.deepEqual(c("tags").defs.map(rel), [CONFIG + ":7"], "an object of the collections array");
  assert.deepEqual([c("site").kind, c("site").defs[0].fields], ["global", 2]);
  assert.deepEqual(c("footer").defs.map(rel), [SITE + ":10"], "the slug of an object given to a function that returns a GlobalConfig");
  assert.ok(!R.collections.has("not-a-config") && !R.collections.has("comment-only"), "a plain object with a slug is no collection");
  assert.deepEqual([R.counts.collection, R.counts.global], [3, 2]);
});

test("uses: collection:, relationTo (a string or an array), global operations and REST URLs", () => {
  const uses = (slug) => R.collections.get(slug).uses.map(rel).sort();
  assert.deepEqual(uses("posts"), [POSTS + ":10", SEED + ":2", SEED + ":7"]);
  assert.deepEqual(uses("tags"), [POSTS + ":10", SEED + ":3"]);
  assert.deepEqual(uses("authors"), [POSTS + ":9", SEED + ":5"]);
  assert.deepEqual(uses("site"), [SEED + ":4", SEED + ":8"], "findGlobal({ slug }) and /api/globals/site");
  assert.ok(!R.collections.has("nothing-here") && !R.collections.has("not-a-collection"), "uses of unknown slugs are not kept");
});

test("REST URLs: the slug after /api, behind any base", () => {
  assert.equal(payloadApi("/api/posts?limit=1"), "posts");
  assert.equal(payloadApi("${base}/cms/api/posts/${id}"), "posts");
  assert.equal(payloadApi("https://x.test/api/globals/site"), "site");
  assert.equal(payloadApi("/api/${slug}"), null);
  assert.equal(payloadApi("/apis/posts"), null);
});

test("extract: the ways a config is typed", () => {
  const d = (text) => extract(text, { file: "/p/src/c.ts", project: true }).payloadDefs.map((x) => [x.kind, x.slug.lit || x.slug.ref, x.fields]);
  assert.deepEqual(d('export const A = { slug: "a", fields: [] } satisfies CollectionConfig'), [["collection", "a", 0]]);
  assert.deepEqual(d('export const A = { slug: "a" } as GlobalConfig'), [["global", "a", null]]);
  assert.deepEqual(d('export function f(): CollectionConfig {\n  return { slug: "a", fields: [{}, {}] }\n}'), [["collection", "a", 2]]);
  assert.deepEqual(d('export const f = (): GlobalConfig => ({ slug: "g" })'), [["global", "g", null]]);
  assert.deepEqual(d('const o = { slug: "x" }\nconst q: CollectionConfig = withX({ slug: "y" })'), [["collection", "y", null]]);
  assert.deepEqual(d('const cfg = buildConfig({ globals: [{ slug: "g1", fields: [] }], collections: [{ slug: "c1" }] })'), [["global", "g1", 0], ["collection", "c1", null]]);
  assert.deepEqual(d('const o = { collections: { slug: "no" } }; type X = CollectionConfig'), [], "not an item of an array, nor typed");
});

suites("Payload", { open: [[SEED, "typescript"], [POSTS, "typescript"], [AUTHORS, "typescript"], [CONFIG, "typescript"]] }, (get) => {
  test("definition: from a collection string, a relationTo, a REST URL and a global slug", async () => {
    const { c } = get();
    assert.deepEqual(await def(c, SEED, '"posts"', 3), [POSTS + ":6"]);
    assert.deepEqual(await def(c, SEED, '"authors"', 3), [AUTHORS + ":7"]);
    assert.deepEqual(await def(c, SEED, "/api/posts", 7), [POSTS + ":6"], "a URL of the REST API is no Medusa route");
    assert.deepEqual(await def(c, SEED, "/api/globals/site", 12), [SITE + ":3"]);
    assert.deepEqual(await def(c, SEED, '"site"', 3), [SITE + ":3"]);
    assert.deepEqual(await def(c, POSTS, '"authors"', 3), [AUTHORS + ":7"]);
    assert.deepEqual(await def(c, POSTS, '"tags"', 3), [CONFIG + ":7"], "the second item of a relationTo array");
    assert.deepEqual(await def(c, POSTS, '"posts", "tags"', 3), [POSTS + ":6"], "the first item");
  });

  test("references: every use of the collection; hover: file, fields, uses", async () => {
    const { c, up } = get();
    same(up, await refs(c, POSTS, 'slug: "posts"', 9), [SEED + ":2", SEED + ":7", POSTS + ":10"]);
    same(up, await refs(c, SEED, '"site"', 3), [SEED + ":4", SEED + ":8"]);
    const h = await hover(c, SEED, '"posts"', 3);
    assert.match(h, /Payload collection\*\* `posts`/);
    assert.match(h, /Defined in `apps\/cms\/src\/collections\/posts\.ts:6`, 3 fields and spreads/);
    assert.match(h, /3 uses in the source/);
    assert.match(await hover(c, SEED, '"site"', 3), /Payload global\*\* `site`\n\nDefined in `apps\/cms\/src\/globals\/site\.ts:3`, 2 fields/);
  });

  test("an unknown slug and an ordinary string get nothing from us", async () => {
    const { c, up } = get();
    assert.equal(await hover(c, SEED, '"nothing-here"', 3), "");
    assert.ok(!/Payload/.test(await hover(c, SEED, "limit", 2)));
    if (!up) assert.deepEqual(await def(c, SEED, '"nothing-here"', 3), []);
  });

  test("an edit that renames a slug moves the answers", async () => {
    const { c, root } = get();
    const text = readFileSync(join(root, SEED), "utf8").replace('"posts", limit', '"authors", limit');
    c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(SEED), version: 2 }, contentChanges: [{ text }] } });
    await new Promise((r) => setTimeout(r, 900));
    const p = { textDocument: { uri: c.uri(SEED) }, position: { line: 1, character: text.split("\n")[1].indexOf('"authors"') + 2 } };
    assert.deepEqual((await c.request("textDocument/definition", p)).map((l) => decodeURIComponent(l.uri).replace("file://" + root + "/", "") + ":" + (l.range.start.line + 1)), [AUTHORS + ":7"]);
  });
});
