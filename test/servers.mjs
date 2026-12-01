// The real server over stdio with a plain client, in both ways it runs: on its own and in front of
// typescript-language-server (skipped when that is not installed).
import { describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fixtureCopy, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

export const installed = spawnSync("sh", ["-c", "command -v typescript-language-server"]).status === 0;

// Defines a suite per way of running; body(get) gets {c, root, up} through get() once the server is initialized.
// open: [[relativePath, languageId], ...] opened before the tests; prepare(root) may write files first.
export function suites(name, { open, prepare, settings, fixture }, body) {
  for (const [label, up] of [["on its own", false], ["in front of typescript-language-server", true]]) {
    describe(name + ", " + label, { skip: up && !installed ? "typescript-language-server is not installed" : false }, () => {
      const state = {};
      before(async () => {
        state.root = fixtureCopy(fixture);
        if (prepare) prepare(state.root);
        state.up = up;
        const launch = runServerResolver("tabhan-typescript.typescript", state.root, Object.assign(up ? {} : { path: "no-such-tsls" }, settings || {}));
        assert.equal(!!launch.env.TABHAN_TS_UPSTREAM, up);
        state.c = new Client(launch, state.root);
        await state.c.initialize();
        for (const [f, lang] of open) state.c.open(f, lang);
      });
      after(() => state.c && state.c.kill());
      body(() => state);
    });
  }
}

export const def = (c, rel, needle, off) => c.request("textDocument/definition", c.at(rel, needle, off)).then((r) => places(c.root, r));
export const refs = (c, rel, needle, off) => c.request("textDocument/references", { ...c.at(rel, needle, off), context: { includeDeclaration: true } }).then((r) => places(c.root, r));
export const hover = (c, rel, needle, off) => c.request("textDocument/hover", c.at(rel, needle, off)).then((h) => (h && h.contents && h.contents.value) || "");

// Our own answers must be exactly these; in front of typescript-language-server its own references may come with them.
export const same = (up, actual, expected, msg) => {
  if (up) { for (const e of expected) assert.ok(actual.includes(e), (msg || "") + " " + e + " in " + actual.join(", ")); }
  else assert.deepEqual([...actual].sort(), [...expected].sort(), msg);
};
