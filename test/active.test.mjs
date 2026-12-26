// The setting "active": off in the folder's .mayoi/settings.json idles the server and the commands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chosen } from "../plugin/active.mjs";

const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
const [server] = manifest.contributes.languageServers;
const launch = (root, settings = {}) => {
  const r = spawnSync(server.resolve.command, server.resolve.args, { input: JSON.stringify({ root, settings }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const choose = (root, active) => {
  mkdirSync(join(root, ".mayoi"), { recursive: true });
  writeFileSync(join(root, ".mayoi/settings.json"), JSON.stringify({ plugins: { [manifest.name]: { active } } }));
};

test("the plugin starts for its languages or a package.json, not with Mayoi", () => {
  assert.ok(!manifest.activation.includes("onStartup"));
  for (const l of server.languages) assert.ok(manifest.activation.includes("onLanguage:" + l), l);
});

test("the folder's file goes before the person's setting", () => {
  const file = (active) => JSON.stringify({ plugins: { p: { active } } });
  assert.equal(chosen("", undefined, "p"), "automatic");
  assert.equal(chosen(file("on"), "off", "p"), "on");
  assert.equal(chosen("", "off", "p"), "off");
});

test("off: the server idles and writes nothing; automatic again without a new install", (t) => {
  const root = mkdtempSync(join(tmpdir(), "tabhan-active-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  choose(root, "off");
  assert.equal(launch(root).args[0], "-e");
  assert.ok(!existsSync(join(root, ".mayoi", manifest.name)));
  choose(root, "automatic");
  assert.ok(launch(root, { active: "off" }).args.includes(root));
});
