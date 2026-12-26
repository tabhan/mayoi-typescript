// A stand-in for Mayoi's "mayoi" module, so that node can run the plugin's commands in tests:
// import this file first (it maps the "mayoi" import to itself), then the plugin's entry file.
// Files and processes are those of this machine; window.pick goes through the same steps as
// Mayoi's own (internal/plugin/prelude.js) and answers with what `mayoi.answers` holds.
import { registerHooks } from "node:module";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { isAbsolute, join } from "node:path";

// Node runs the .ts files itself (type stripping) from 22.18 on.
export const canRun = !!globalThis.process.features.typescript && typeof registerHooks === "function";
if (canRun) {
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === "mayoi" ? { url: import.meta.url, shortCircuit: true } : next(specifier, context);
    },
  });
}

// Imports a plugin file without the timers it sets as it loads (the checks a plugin runs a few
// seconds after Mayoi starts would fall into the middle of a test).
export async function load(url) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms >= 1000 ? 0 : real(fn, ms, ...rest));
  try { return await import(url); } finally { globalThis.setTimeout = real; }
}

// What a test sets and reads.
export const mayoi = {
  root: "",
  remote: false,
  settings: {},
  down: false,          // the folder's machine does not answer
  answers: [],          // for window.pick, in order: (items, opts) => index | undefined
  notifyAnswer: false,  // for window.notify with an action
  picks: [],            // [{items: what the host got, placeholder}]
  notes: [],            // window.notify messages
  failures: [],         // window.fail messages
  progress: [],         // window.progress titles
  opened: [],           // [{path, line}]
  revealed: [],         // 0-based lines
  runs: [],             // process.run calls: [{command, args}]
  reads: [],            // workspace.readFile paths
  stats: [],            // workspace.stat paths
  logs: [],
  stored: new Map(),
  storageWrites: 0,
  documents: [],
  reset(root) {
    Object.assign(this, { root, remote: false, settings: {}, down: false, answers: [], notifyAnswer: false, picks: [], notes: [], failures: [],
      progress: [], opened: [], revealed: [], runs: [], reads: [], stats: [], logs: [], stored: new Map(), storageWrites: 0, documents: [] });
  },
  // Sends an event to the plugin's listeners, as Mayoi does.
  async emit(name, data) { for (const fn of listeners.get(name) || []) await fn(data); },
  run: (id, arg) => commandFns.get(id)(arg),
  has: (id) => commandFns.has(id),
};

const commandFns = new Map(), listeners = new Map();
const abs = (p) => (isAbsolute(p) ? p : join(mayoi.root, p));
const gone = () => new Error("ssh: connect to host box port 22: Connection timed out");
console.log = (...a) => mayoi.logs.push(a.join(" "));

export const commands = {
  register(id, fn) { commandFns.set(id, fn); return { dispose: () => commandFns.delete(id) }; },
  run: async (id, arg) => commandFns.get(id)?.(arg),
  list: async () => [...commandFns.keys()].map((id) => ({ id, title: id })),
};
export const events = {
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return { dispose: () => listeners.get(name).delete(fn) }; },
};
export const settings = {
  get: (key) => mayoi.settings[key],
  all: () => mayoi.settings,
  onChange: (fn) => events.on("settings.changed", fn),
};
export const storage = {
  get: (key) => (mayoi.stored.has(key) ? JSON.parse(mayoi.stored.get(key)) : null),
  set: (key, value) => { mayoi.storageWrites++; mayoi.stored.set(key, JSON.stringify(value)); },
};
export const workspace = {
  root: async () => mayoi.root,
  isRemote: async () => mayoi.remote,
  async open(path, opts) { mayoi.opened.push({ path, line: opts?.line }); },
  async readFile(path) {
    mayoi.reads.push(path);
    if (mayoi.down) throw gone();
    return readFileSync(abs(path), "utf8");
  },
  async writeFile(path, text) {
    if (mayoi.down) throw gone();
    writeFileSync(abs(path), text);
  },
  // null for a missing file and for a call that failed alike, as Mayoi's.
  async stat(path) {
    mayoi.stats.push(path);
    if (mayoi.down) return null;
    try { const s = statSync(abs(path)); return { isDir: s.isDirectory(), size: s.size, mtime: Math.floor(s.mtimeMs) }; } catch (e) { return null; }
  },
  documents: async () => mayoi.documents,
  // As Mayoi's, for a pattern naming a file: every file but those of installed packages.
  async findFiles(glob) {
    const name = glob.replace(/[{}]/g, "");
    const out = [];
    const walk = (dir) => {
      for (const e of readdirSync(join(mayoi.root, dir), { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === ".git") continue;
        const rel = dir ? dir + "/" + e.name : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.name === name) out.push(rel);
      }
    };
    walk("");
    return out;
  },
};
export const window = {
  // As the prelude: the items are copied twice and serialised; the answer is the plugin's own item.
  async pick(items, opts) {
    const list = items.map((it) => (typeof it === "string" ? { label: it } : it));
    const sent = JSON.parse(JSON.stringify({ items: list.map(({ label, description, detail, icon }) => ({ label, description, detail, icon })), placeholder: opts?.placeholder }));
    mayoi.picks.push(sent);
    const answer = mayoi.answers.shift();
    const i = await (answer ? answer(sent.items, opts) : undefined);
    return i == null || i < 0 ? undefined : items[i];
  },
  async notify(message, opts) { mayoi.notes.push(message); return opts?.action ? mayoi.notifyAnswer : false; },
  async fail(message) { mayoi.failures.push(message); },
  progress(title, fn) { mayoi.progress.push(title); return Promise.resolve().then(fn); },
};
export const process = {
  run(command, args, opts) {
    mayoi.runs.push({ command, args });
    if (mayoi.down) return Promise.reject(gone());
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: opts?.cwd ? abs(opts.cwd) : mayoi.root });
      let stdout = "", stderr = "";
      child.stdout.on("data", (d) => { stdout += d; });
      child.stderr.on("data", (d) => { stderr += d; });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
      child.stdin.end(opts?.input ?? "");
    });
  },
};
export const editor = {
  // The file opened last, as the editor in front.
  async active() {
    const last = mayoi.opened[mayoi.opened.length - 1];
    if (!last) return null;
    const path = abs(last.path);
    return { document: { path, text: async () => readFileSync(path, "utf8"), lineAt: async (n) => readFileSync(path, "utf8").split("\n")[n] }, reveal: async (line) => { mayoi.revealed.push(line); } };
  },
};
