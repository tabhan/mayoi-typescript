import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export const repo = new URL("..", import.meta.url).pathname;

// Every copy goes when the test process ends.
const made = [];
process.on("exit", () => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

export function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

// A copy of the fixture Medusa project (a pnpm workspace with a compiled framework in node_modules).
export function fixtureCopy(name = "medusa") {
  const dir = tempDir("tabhan-typescript-");
  cpSync(join(repo, "test/fixtures", name), dir, { recursive: true });
  return dir;
}

export function manifestResolve(id = "tabhan-typescript.typescript") {
  return JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8")).contributes.languageServers.find((s) => s.id === id).resolve;
}

// Runs a server's resolver exactly as Mayoi does: sh -c <launch.sh> ... from plugin.json.
export function runServerResolver(id, root, settings = {}, env = process.env) {
  const r = manifestResolve(id);
  const out = spawnSync(r.command, r.args, { input: JSON.stringify({ root, settings }), encoding: "utf8", env });
  if (out.status !== 0) throw new Error("resolver failed: " + out.stderr);
  return JSON.parse(out.stdout);
}
