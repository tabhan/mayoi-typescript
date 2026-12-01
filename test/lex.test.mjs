import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { lex, bare, matchClose } = require("../src/server/lex.js");
const { original, decodeLine } = require("../src/server/sourcemap.js");

test("comments are blanked, strings are found, offsets stay", () => {
  const text = 'const a = "x//y" // emitEventStep({eventName: "c"})\n/* "d" */ const b = \'e\'\nconst c = `t ${"in"} u`';
  const { code, strings } = lex(text);
  assert.equal(code.length, text.length);
  assert.ok(!code.includes("emitEventStep") && !code.includes('"d"'));
  assert.deepEqual(strings.map((s) => s.value), ["x//y", "e", 't ${"in"} u']);
  assert.deepEqual(strings.map((s) => s.quote), ['"', "'", "`"]);
});

test("a regular expression with a quote does not open a string", () => {
  const { strings } = lex("const re = /[\"']/g\nconst s = 'ok'");
  assert.deepEqual(strings.map((s) => s.value), ["ok"]);
});

test("bare blanks string text and matchClose finds the bracket", () => {
  const { code, strings } = lex('f({ a: ")", b: [1] })');
  const b = bare(code, strings);
  assert.equal(matchClose(b, 1), b.length - 1);
  assert.equal(matchClose(b, b.indexOf("[")), b.indexOf("]"));
});

test("source maps: the original line of a compiled one, when the original is on disk", () => {
  const dist = join(repo, "test/fixtures/medusa/node_modules/@medusajs/core-flows/dist/product/workflows/create-products.js");
  const o = original(dist, 11, 4);
  assert.match(o.file, /core-flows\/src\/product\/workflows\/create-products\.ts$/);
  assert.deepEqual([o.line, o.character], [2, 31]);
  // A line without a mapping, and a file without a map, stay where they are.
  assert.deepEqual(original(dist, 3, 0), { file: dist, line: 3, character: 0 });
  const plain = join(repo, "test/fixtures/medusa/node_modules/@medusajs/product/dist/index.js");
  assert.deepEqual(original(plain, 1, 2), { file: plain, line: 1, character: 2 });
  assert.deepEqual(decodeLine("AAAA,CAAC", { src: 0, line: 0, col: 0 }), [[0, 0, 0, 0], [1, 0, 0, 1]]);
});

test("source maps: a map whose original is missing keeps the compiled file", () => {
  const dist = join(repo, "test/fixtures/medusa/node_modules/@medusajs/core-flows/dist/product/workflows/create-products.js");
  assert.ok(readFileSync(dist + ".map", "utf8").includes("create-products.ts"));
});

test("the lexer skips a regular expression with a quote inside a template's expression", () => {
  const { strings } = lex("const q = (v) => `'${v.replace(/'/g, \"''\")}'`;\nGiven('after it', () => {});");
  assert.deepEqual(strings.map((s) => s.value).filter((v) => v === "after it"), ["after it"]);
  const div = lex("const a = `${x / 2}`; const b = 'q'; const c = `${y / 3}`;").strings.map((s) => s.value);
  assert.deepEqual(div, ["${x / 2}", "q", "${y / 3}"], "a division is no regular expression");
});
