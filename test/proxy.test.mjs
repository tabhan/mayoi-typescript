// The proxy with a fake upstream server: it forwards what it does not answer, merges hover and references, answers
// when the upstream is slow or gone, and starts the upstream again once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureCopy, runServerResolver, tempDir } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const SUB = "apps/backend/src/subscribers/brand-created.ts";

// A language server that answers initialize, and for hover/references/definition what mode says.
const FAKE = (mode) => `
const MODE = ${JSON.stringify(mode)};
let buf = Buffer.alloc(0);
const send = (m) => { const b = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m })); process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n"); process.stdout.write(b); };
process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const end = buf.indexOf("\\r\\n\\r\\n"); if (end < 0) return;
    const len = Number(/Content-Length: (\\d+)/i.exec(buf.subarray(0, end).toString())[1]);
    if (buf.length < end + 4 + len) return;
    const m = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString()); buf = buf.subarray(end + 4 + len);
    if (m.method === "initialize") send({ id: m.id, result: { capabilities: { hoverProvider: true } } });
    else if (m.method === "textDocument/hover") { if (MODE === "die") process.exit(3); send({ id: m.id, result: { contents: { kind: "markdown", value: "from upstream" } } }); }
    else if (m.method === "textDocument/references") send({ id: m.id, result: [{ uri: m.params.textDocument.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }] });
    else if (m.method === "textDocument/definition") { if (MODE === "slow") continue; send({ id: m.id, result: [] }); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: null });
  }
});`;

async function start(mode) {
  const root = fixtureCopy();
  const script = join(tempDir("fake-ts-"), "fake.cjs");
  writeFileSync(script, FAKE(mode));
  const launch = runServerResolver("tabhan-medusa.typescript", root, { path: "no-such-tsls" });
  launch.env.TABHAN_MEDUSA_UPSTREAM = JSON.stringify({ command: process.execPath, args: [script], env: {} });
  const c = new Client(launch, root);
  await c.initialize();
  c.open(SUB, "typescript");
  return c;
}

test("hover joins ours with the upstream's, references add ours to the upstream's, other requests go through", async () => {
  const c = await start("ok");
  try {
    const h = await c.request("textDocument/hover", c.at(SUB, '"brand.audited"', 3));
    assert.match(h.contents.value, /Medusa event\*\* `brand\.audited`[\s\S]*---[\s\S]*from upstream/);
    const r = places(c.root, await c.request("textDocument/references", { ...c.at(SUB, '"brand.audited"', 3), context: {} }));
    assert.deepEqual(r.sort(), [SUB + ":1", SUB + ":10", "apps/backend/src/workflows/create-brand.ts:15"].sort());
    const none = await c.request("textDocument/hover", c.at(SUB, "SubscriberArgs", 3));
    assert.equal(none.contents.value, "from upstream", "nothing of ours here: the upstream's answer as it is");
  } finally { c.kill(); }
});

test("a definition of ours is answered without waiting for a slow upstream", async () => {
  const c = await start("slow");
  try {
    const t = Date.now();
    const r = await c.request("textDocument/definition", c.at(SUB, '"brand.audited"', 3));
    assert.deepEqual(places(c.root, r), ["apps/backend/src/workflows/create-brand.ts:15"]);
    assert.ok(Date.now() - t < 1500);
  } finally { c.kill(); }
});

test("an upstream that ends is started again once; its open request gets ours", async () => {
  const c = await start("die");
  try {
    const h = await c.request("textDocument/hover", c.at(SUB, '"brand.audited"', 3));
    assert.match(h.contents.value, /Medusa event/);
    await new Promise((r) => setTimeout(r, 500));
    assert.match(c.stderr, /ended \(code 3\): starting it again/);
    const r = await c.request("textDocument/definition", c.at(SUB, '"brand.audited"', 3));
    assert.deepEqual(places(c.root, r), ["apps/backend/src/workflows/create-brand.ts:15"]);
  } finally { c.kill(); }
});
