// tabhan-typescript: Go to Project Definition, Rebuild Index and the install prompt for typescript-language-server. The
// language server itself is in src/server (see scripts/build.mjs). Ids use PREFIX (./id.mjs).
import { commands, events, process, settings, storage, window, workspace } from "mayoi";
import { chosen } from "./active.mjs";
import { appDirs } from "./apps.mjs";
import { HANDED, handOff } from "./handoff.mjs";
import { PREFIX } from "./id.mjs";
import { LAUNCHER, RESOLVER, resolverArgs } from "./launch.mjs";
import { createRunner } from "./node.mjs";
import { itemsOf, typeItems } from "./items.mjs";
import { pickLarge, timer } from "./pick.mjs";
import { CHECK, asked, forLanguage, missing, missingKey, npmError, report, shouldAsk, wanted } from "./programs.mjs";
import { fileCache, hostOf, isMissing, parseDone, reaches, serversLikely } from "./reindex.mjs";

// app: the project's folder below the opened one, with a slash ("" for that folder): the index's paths are in it.
type Place = { root: string; dir: string; app: string };
type Stat = { mtime: number; size: number };
type Done = { token: string; ok: boolean; message: string };

// Runs scripts on the folder's machine: with sh, or with node itself where there is no sh (Windows).
const runner = createRunner((command: string, args: string[], opts: unknown) => process.run(command, args, opts), LAUNCHER, PREFIX);

const SERVER_LANGUAGES = ["typescript", "javascript", "react"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => String(e instanceof Error ? e.message : e);

// The setting "active" for root: the folder's .mayoi/settings.json, read on the folder's machine (Mayoi takes no
// plugin setting from it), else the person's.
async function activeMode(root: string): Promise<string> {
  let text = "";
  try { text = await workspace.readFile(root + "/.mayoi/settings.json"); } catch (e) { /* no such file */ }
  return chosen(text, settings.get("active"), PREFIX);
}
// Whether root has the plugin off, after saying so: what is the command asked for.
async function off(root: string, what: string) {
  if ((await activeMode(root)) !== "off") return false;
  await window.notify(what + " is off in this folder: the setting plugins." + PREFIX + ".active is \"off\".");
  return true;
}

// The folder of the project below root: root itself when it has one of these files, else the first subfolder that
// has a package.json or composer.json; null for none. The language server picks the same (src/resolver.js).
async function appOf(root: string): Promise<string | null> {
  if (await has(root, ["package.json", "pnpm-workspace.yaml", "composer.json"])) return "";
  const dirs = (await appDirs(workspace, root, "package.json")).concat(await appDirs(workspace, root, "composer.json"));
  dirs.sort((x: string, y: string) => x.split("/").length - y.split("/").length || (x < y ? -1 : x > y ? 1 : 0));
  return dirs.length ? dirs[0] : null;
}
// Whether there is a package.json or workspace file, at the root or in a subfolder.
async function packaged(root: string) {
  return (await has(root, ["pnpm-workspace.yaml"])) || (await appDirs(workspace, root, "package.json")).length > 0;
}

// Whether the folder is this plugin's: a JavaScript project, a folder where a file of its languages was opened, or
// "on". Elsewhere its commands only say why, and its keys go to the plugins the folder is for (handoff.mjs).
async function takes(root: string) {
  const mode = await activeMode(root);
  if (mode !== "automatic") return mode === "on";
  const open = openedLanguages(root);
  return SERVER_LANGUAGES.concat("gherkin").some((l) => open.has(l)) || (await packaged(root));
}
// Whether the command what is not for this folder, after saying why.
async function refused(root: string, what: string) {
  if (await off(root, what)) return true;
  if (await takes(root)) return false;
  await window.notify(what + " needs a JavaScript or TypeScript project: a package.json, or a file of these opened.");
  return true;
}

// The storage folder, where the language servers write items.json: {root, dir}, or null after saying why there is none.
async function storageDir(what: string): Promise<Place | null> {
  const root = await workspace.root();
  if (!root) {
    await window.notify(what + " needs a folder.");
    return null;
  }
  const storagePath = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
  if (storagePath.startsWith("/") && (await workspace.isRemote())) {
    await window.notify(what + " needs a storagePath relative to the project in SSH folders.");
    return null;
  }
  // A machine that does not answer is told as such later, not as a folder that is not this plugin's.
  if ((await reachable({ root, dir: "", app: "" })) && (await refused(root, what))) return null;
  const found = await appOf(root);
  const app = found ? found + "/" : "";
  const base = found ? root + "/" + found : root;
  return { root: base, app, dir: storagePath.startsWith("/") ? storagePath : base + "/" + storagePath };
}

// ---- The folder's machine ----
// workspace.stat answers null for a missing file and for a call that failed alike, so a dropped SSH connection
// looks like a missing index. The folder itself is never missing: when it does not answer either, the connection is gone.
async function reachable(at: Place) {
  try { return !!(await workspace.stat(at.root)); } catch (e) { return false; }
}
const LOST = "Lost the connection to ";
function lost(at: Place) {
  return new Error(LOST + (hostOf(at.root) || "the folder's machine") + ". Reconnect and run the command again.");
}
const failure = (what: string, e: unknown) => (message(e).startsWith(LOST) ? message(e) : what + message(e));

async function read(file: string): Promise<string | null> {
  try { return await workspace.readFile(file); } catch (e) { if (isMissing(e)) return null; throw e; }
}

async function stats(at: Place, names: string[]): Promise<(Stat | null)[]> {
  const st = await Promise.all(names.map((n) => workspace.stat(at.dir + "/" + n).catch(() => null)));
  if (st.some((x: Stat | null) => !x) && !(await reachable(at))) throw lost(at);
  return st;
}

// Reads a file of the storage folder every 500 ms until ready(its text) answers a value, for ms at most (then
// undefined). Three reads in a row that fail with the machine not answering end it.
async function poll(at: Place, name: string, ms: number, ready: (text: string | null) => unknown): Promise<unknown> {
  let errors = 0;
  for (const end = Date.now() + ms; Date.now() < end;) {
    let text: string | null = null;
    try {
      text = await read(at.dir + "/" + name);
      errors = 0;
    } catch (e) {
      if (await reachable(at)) errors = 0;
      else if (++errors >= 3) throw lost(at);
    }
    const v = ready(text);
    if (v !== undefined) return v;
    await sleep(500);
  }
  return undefined;
}

// The languages of the files opened in each folder since the plugin started: a language server runs for a language
// once a file of it was opened.
const opened = new Map<string, Set<string>>();
function openedLanguages(root: string): Set<string> {
  let s = opened.get(root);
  if (!s) opened.set(root, (s = new Set()));
  return s;
}

for (const name of ["editor.open", "editor.focus"] as const) {
  events.on(name, async (e) => {
    const root = await workspace.root();
    if (!root || !e.language || openedLanguages(root).has(e.language)) return;
    openedLanguages(root).add(e.language);
    const mode = await activeMode(root);
    if (mode === "on" || (mode === "automatic" && (await jsProject(root)))) checkPrograms(false, e.language);
  });
}

// ---- Building the index ----
// A command cannot send a language server a message, so it writes a token to the storage folder's "reindex" file:
// every running server answers in reindex.ack, rebuilds, writes items.json and then reindex.done ("<token>" or
// "<token> fail <message>"). Mayoi starts a server when a file of its language opens: when none was opened in this
// folder, or none answers within 10 s, the server's script builds the index once on the folder's machine instead.
// One build runs per storage folder at a time: callers during it share it.
const builds = new Map<string, Promise<void>>();
function build(at: Place): Promise<void> {
  let b = builds.get(at.dir);
  if (!b) {
    b = run(at);
    builds.set(at.dir, b);
    b.then(() => {}, () => {}).then(() => builds.delete(at.dir));
  }
  return b;
}

async function run(at: Place): Promise<void> {
  const token = String(Date.now());
  const t = timer();
  let servers = serversLikely(openedLanguages(at.root), SERVER_LANGUAGES), answered = false;
  try {
    await workspace.writeFile(at.dir + "/reindex", token);
  } catch (e) {
    if (!(await reachable(at))) throw lost(at);
    servers = false; // no storage folder yet: no server ever ran here
  }
  if (servers) {
    answered = !!(await window.progress("Waiting for the language servers…",
      () => poll(at, "reindex.ack", 10000, (text) => (reaches(text, token) ? true : undefined))));
    t.lap("ack");
  }
  if (!answered) {
    await window.progress("Indexing the project…", async () => {
      const input = JSON.stringify({ settings: settings.all() });
      // The resolver is large: where there is no sh (Windows) it goes in on stdin.
      const r = await runner.parts(resolverArgs("index"), RESOLVER, ["index"], { cwd: at.root, timeout: 60000 }, input);
      if (r.code !== 0) throw new Error(r.stderr.trim() || "the index could not start");
      const launch = JSON.parse(r.stdout);
      // process.run takes no environment: env sets the launch's (the plugin's name for the log).
      const b = await runner.env(launch.env || {}, launch.command, launch.args.concat(token), { cwd: at.root, timeout: 300000 });
      if (b.code !== 0) throw new Error(b.stderr.trim().split("\n").pop() || "the index build failed");
    });
    t.lap("build without a server");
    console.log("index: " + t.text());
    return;
  }
  const done = (await window.progress("Indexing the project…", () => poll(at, "reindex.done", 120000, (text) => {
    const d = parseDone(text);
    return d && reaches(d.token, token) ? d : undefined;
  }))) as Done;
  t.lap("build by the servers");
  console.log("index: " + t.text());
  if (!done) throw new Error("the language servers did not finish the index within 120 s; see Plugins → Show Plugin Log");
  if (!done.ok) throw new Error((done.message || "the language servers could not build the index") + "; see Plugins → Show Plugin Log");
}

// What was made from items.json is kept while the file has the same mtime and size.
const made = fileCache(40 << 20);

// The stat of items.json, after building the index when it is missing. null after a message when that fails.
async function ensure(at: Place): Promise<Stat | null> {
  try {
    let st = (await stats(at, ["items.json"]))[0];
    if (!st) {
      await build(at);
      st = (await stats(at, ["items.json"]))[0];
    }
    if (!st) throw new Error("the index has no search list; see Plugins → Show Plugin Log");
    return st;
  } catch (e) {
    await window.fail(failure("Building the index failed: ", e));
    return null;
  }
}

async function loadItems(at: Place): Promise<any[] | null> {
  const st = await ensure(at);
  if (!st) return null;
  const file = at.dir + "/items.json";
  const kept = made.get(file, st);
  if (kept !== undefined) return kept;
  try {
    const t = timer();
    const text = await workspace.readFile(file);
    t.lap("read");
    const list = JSON.parse(text);
    t.lap("parse");
    made.set(file, st, list);
    console.log("index: items.json (" + text.length + " characters, " + list.length + " items): " + t.text());
    return list;
  } catch (e) {
    await window.fail((isMissing(e) || (await reachable(at))) ? "The search list could not be read; run Rebuild Index." : message(lost(at)));
    return null;
  }
}

// Rebuild Index: the language servers build their index again now.
async function rebuildIndex(arg?: string) {
  const root = await workspace.root();
  const mine = !!root && (await takes(root));
  if (arg === HANDED) {
    if (!mine) return false;
    await rebuild();
    return true;
  }
  // Both rebuild in a folder that is both's (a PHP project with JavaScript).
  const other = root && (await appDirs(workspace, root, "composer.json")).length > 0
    ? handOff(commands, PREFIX, ["tabhan-oro.rebuildIndex", "tabhan-symfony.rebuildIndex"]) : Promise.resolve(false);
  if (!mine && (await other)) return true;
  await Promise.all([rebuild(), other]);
  return true;
}
async function rebuild() {
  const at = await storageDir("Rebuild Index");
  if (!at) return;
  try {
    await build(at);
    await window.notify("Index rebuilt.");
  } catch (e) {
    await window.fail(failure("Rebuild Index failed: ", e));
  }
}
commands.register(PREFIX + ".rebuildIndex", rebuildIndex);

// Go to Project Definition: a box of types (with counts), then a search box over what the index holds of that type.
async function goToDefinition() {
  const at = await storageDir("Go to Project Definition");
  if (!at) return;
  const t = timer();
  const list = await loadItems(at);
  if (!list) return;
  t.lap("list");
  if (!list.length) {
    await window.notify("No names were found. The folder needs a Medusa, Payload, Puck or playwright-bdd package, or a Symfony or Oro project.");
    return;
  }
  const type = await window.pick(typeItems(list), { placeholder: "Go to a definition: choose a type" });
  if (!type) return;
  const shown = itemsOf(list, type.kind);
  t.lap("items");
  const picked = pickLarge(window, shown, { placeholder: "Go to " + (type.kind ? type.label.toLowerCase() : "a definition") + " by name" });
  console.log("Go to Project Definition: " + shown.length + " items; " + t.text());
  const it = await picked;
  if (it && it.file) await workspace.open((it.file.startsWith("/") ? "" : at.app) + it.file, { line: it.line + 1 });
}
// The key's command: a PHP project that the Oro plugin takes gets its search; goToJsDefinition is always this one's.
commands.register(PREFIX + ".goToDefinition", async (arg?: string) => {
  const root = await workspace.root();
  if (arg === HANDED) {
    if (!root || !(await takes(root))) return false;
  } else if (root && ((await appDirs(workspace, root, "composer.json")).length > 0 || !(await takes(root)))
    && (await handOff(commands, PREFIX, ["tabhan-oro.goToOroSymbol"]))) return true;
  await goToDefinition();
  return true;
});
commands.register(PREFIX + ".goToJsDefinition", goToDefinition);

// ---- The programs the plugin needs on the folder's machine ----

type Program = { name: string; label: string; setting: string; packages: string[]; what: string; languages: string[] };
const programs: Program[] = [{ name: "typescript-language-server", label: "typescript-language-server", setting: "path",
  packages: ["typescript-language-server", "typescript@5"], what: "TypeScript", languages: SERVER_LANGUAGES }];

// node -e <script> <args> on the folder's machine, with the node the servers' launcher finds.
function node(root: string, script: string, args: string[], timeout: number) {
  return runner.node(script, args, { cwd: root, timeout });
}

const ASKED = "missingProgramsPrompts";
const looked = new Set<string>(); // folder + language looked at since the plugin started
let checking = false;
let checks: Promise<void> = Promise.resolve();

// Looks for the programs on the folder's machine: all of them, or those serving language. When some are missing it
// says so and offers to install those npm brings. Unasked (ask not set) it looks once per folder and language while
// the plugin runs, and a notification that went unanswered comes back the next times the folder opens (shouldAsk).
function checkPrograms(ask = false, language = "") {
  if (ask) return check(true, "");
  if (language && !forLanguage(programs, language).length) return Promise.resolve();
  checks = checks.then(() => check(false, language)).catch((e) => console.error(String(e)));
  return checks;
}

async function check(ask: boolean, language: string) {
  const root = await workspace.root();
  if (!root || checking) return;
  if (!ask) {
    if (looked.has(root + "\n") || looked.has(root + "\n" + language)) return;
    looked.add(root + "\n" + language);
  }
  checking = true;
  try {
    const list = wanted(forLanguage(programs, language), settings.all());
    if (!list.length) return;
    const r = await node(root, CHECK, [JSON.stringify(list.map((p: { program: string }) => p.program))], 30000);
    if (r.code !== 0) {
      if (ask) await window.fail(r.stderr.trim() || "node was not found");
      return; // no node: the servers' own messages say so
    }
    const env = JSON.parse(r.stdout);
    const miss = missing(list, env.found);
    const key = missingKey(miss);
    const before = storage.get<Record<string, number>>(ASKED, { folder: true });
    if (!miss.length) {
      if (before && Object.keys(before).length) storage.set(ASKED, {}, { folder: true });
      if (ask) await window.notify("The language servers are installed.");
      return;
    }
    if (!ask && !shouldAsk(before, key)) return;
    // Kept only once the notification went unanswered, never before it showed.
    const unanswered = () => { if (!ask) storage.set(ASKED, asked(before, key), { folder: true }); };
    const { message: text, packages } = report(miss, (await workspace.isRemote()) ? env.host : "");
    if (!packages.length || !env.npm) {
      await window.notify(text + (packages.length ? " Install with: npm install -g " + packages.join(" ") : ""));
      unanswered();
      return;
    }
    if (!(await window.notify(text, { action: "Install" }))) {
      unanswered();
      return;
    }
    // npm with node's folder on its PATH: its "#!/usr/bin/env node" line may find none otherwise.
    // On Windows npm is npm.cmd, which only a shell starts.
    const script = "const path = require('path'); const env = Object.assign({}, process.env, { PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '') });"
      + " const bat = /\\.(cmd|bat)$/i.test(process.argv[1]);"
      + " const r = require('child_process').spawnSync(bat ? '\"' + process.argv[1] + '\"' : process.argv[1], process.argv.slice(2), { stdio: 'inherit', env, shell: bat });"
      + " process.exit(r.status === null ? 1 : r.status);";
    const done = await window.progress("Installing " + packages.join(", ") + "…",
      () => node(root, script, [env.npm, "install", "-g"].concat(packages), 600000));
    if (done.code !== 0) {
      await window.fail("npm install -g " + packages.join(" ") + " failed: " + npmError(done.stderr, done.stdout));
      return;
    }
    if (before && Object.keys(before).length) storage.set(ASKED, {}, { folder: true });
    // A plugin cannot restart a language server: the list of Show Language Servers can.
    if (await window.notify("Installed. Restart the language servers, or reopen the folder, to use them.", { action: "Show Language Servers" })) {
      await commands.run("plugins.languageServers").catch(() => {});
    }
  } catch (e) {
    if (ask) await window.fail(message(e));
    else console.error(String(e));
  } finally {
    checking = false;
  }
}
commands.register(PREFIX + ".installServers", async () => {
  const root = await workspace.root();
  if (root && (await refused(root, "Install Missing Language Servers"))) return;
  await checkPrograms(true);
});

// Whether the folder has one of names at its root.
async function has(root: string, names: string[]) {
  try {
    for (const f of names) if (await workspace.stat(root + "/" + f)) return true;
  } catch (e) { /* the machine does not answer */ }
  return false;
}

// Whether the folder looks like a JavaScript, TypeScript or PHP (Symfony, Oro) project: a package.json, a workspace
// file or a composer.json. Only there the plugin looks for its programs as a file of its languages opens.
const projects = new Map<string, Promise<boolean>>();
function jsProject(root: string): Promise<boolean> {
  let c = projects.get(root);
  if (!c) {
    c = appOf(root).then((app) => app !== null);
    projects.set(root, c);
  }
  return c;
}

// As the plugin starts and as the window's folder changes: looks for the programs in a JavaScript project. A PHP
// project without package.json is asked nothing until a file of the plugin's languages is open.
async function folderOpened() {
  const root = await workspace.root();
  if (!root) return;
  let open: string[] = [];
  try {
    open = (await workspace.documents()).map((d: { language?: string }) => d.language || "").filter(Boolean);
  } catch (e) { /* none open */ }
  for (const l of open) openedLanguages(root).add(l);
  const mode = await activeMode(root);
  if (mode === "off") return;
  if (mode === "on" || (await packaged(root))) checkPrograms();
  else if (open.some((l) => SERVER_LANGUAGES.includes(l)) && (await jsProject(root))) checkPrograms();
}
setTimeout(folderOpened, 2000);
events.on("workspace.changed", folderOpened);
