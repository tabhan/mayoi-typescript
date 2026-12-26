import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { build, launchModule, localFiles } from "../scripts/build.mjs";
import { repo } from "./helpers.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));

test("plugin.json embeds the current resolver (run node scripts/build.mjs)", () => {
  assert.equal(readFileSync(join(repo, "plugin.json"), "utf8"), build());
});

test("plugin/launch.mjs and src/local hold the current launcher and resolver (run node scripts/build.mjs)", () => {
  assert.equal(readFileSync(join(repo, "plugin/launch.mjs"), "utf8"), launchModule());
  for (const [file, text] of Object.entries(localFiles())) assert.equal(readFileSync(join(repo, file), "utf8"), text, file);
});

test("name, version and the one language server for the TypeScript languages", () => {
  assert.equal(manifest.name, "tabhan-typescript");
  assert.equal(manifest.displayName, "TypeScript & JavaScript (Medusa, Symfony, Oro, Playwright-BDD)");
  assert.match(manifest.version, /^\d+\.\d+\.\d+(-dev)?$/, "a release X.Y.Z, or the next version with -dev on develop");
  const [s, ...more] = manifest.contributes.languageServers;
  assert.equal(more.length, 0);
  assert.equal(s.id, "tabhan-typescript.typescript");
  assert.deepEqual(s.languages, ["typescript", "javascript", "react", "gherkin"]);
  assert.deepEqual(manifest.contributes.languages.map((l) => [l.id, l.extensions]), [["gherkin", [".feature"]]]);
  assert.equal(s.install, "npm install -g typescript-language-server typescript@5");
  assert.equal(s.command, undefined, "command and resolve are exclusive");
  assert.equal(s.resolve.command, "sh");
  assert.equal(s.resolve.args[4], "typescript", "mode argument");
  assert.deepEqual(s.localResolve, { command: "node", script: "src/local/typescript.cjs" });
  for (const a of s.resolve.args) assert.ok(!a.includes("${"), "Mayoi would substitute ${...}");
  // Linux allows one argument 128 KiB: the resolver is cut into parts that a short script joins.
  for (const a of s.resolve.args) assert.ok(Buffer.byteLength(a) < 32 * 1024, "an argument of " + Buffer.byteLength(a) + " bytes");
  assert.ok(Buffer.byteLength(s.resolve.args.join(" ")) < 900 * 1024);
});

test("settings have valid types and defaults, and the storage folder is this plugin's", () => {
  const types = { string: "string", number: "number", boolean: "boolean", array: "object" };
  for (const [k, v] of Object.entries(manifest.contributes.settings)) {
    assert.ok(types[v.type], k + " type");
    assert.equal(typeof v.default, types[v.type], k + " default");
    assert.ok(v.description, k + " description");
  }
  assert.equal(manifest.contributes.settings.storagePath.default, ".mayoi/tabhan-typescript");
});

test("every contribution id, command and shortcut uses the plugin's prefix; main exists", () => {
  const ids = [...manifest.contributes.commands.map((c) => c.id), ...manifest.contributes.languageServers.map((s) => s.id)];
  for (const id of ids) assert.ok(id.startsWith("tabhan-typescript."), id);
  for (const c of manifest.contributes.commands) assert.ok(c.title && c["title:zh-Hans"], c.id);
  const cmds = new Set(manifest.contributes.commands.map((c) => c.id));
  assert.deepEqual([...cmds].sort(), ["tabhan-typescript.goToDefinition", "tabhan-typescript.goToJsDefinition", "tabhan-typescript.installServers", "tabhan-typescript.rebuildIndex"]);
  for (const k of manifest.contributes.keybindings) assert.ok(cmds.has(k.command), k.command);
  assert.deepEqual(manifest.contributes.keybindings.map((k) => [k.key, k.mac]), [["ctrl+;", "cmd+;"], ["ctrl+alt+;", "cmd+alt+;"], ["ctrl+shift+;", "cmd+shift+;"], ["ctrl+alt+shift+;", "cmd+alt+shift+;"]]);
  assert.equal(statSync(join(repo, manifest.main)).isFile(), true);
  assert.match(readFileSync(join(repo, "plugin/id.mjs"), "utf8"), /PREFIX = "tabhan-typescript"/);
});

test("main.ts is valid TypeScript for node's type stripping", () => {
  execFileSync(process.execPath, ["--experimental-strip-types", "--check", join(repo, "plugin/main.ts")]);
});

// The words are not in the repository: TABHAN_PRIVATE_NAMES (comma-separated) names them; the check is skipped without it.
const names = (process.env.TABHAN_PRIVATE_NAMES || "").split(",").map((n) => n.trim()).filter(Boolean);
test("nothing of a private project leaks into the repository", { skip: names.length ? false : "TABHAN_PRIVATE_NAMES is not set" }, () => {
  const forbidden = names.map((n) => new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === ".git" || e.name === "node_modules" && dir === repo) return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
  for (const f of walk(repo)) {
    const text = readFileSync(f, "utf8");
    for (const re of forbidden) assert.ok(!re.test(text), f + " mentions " + re);
  }
});
