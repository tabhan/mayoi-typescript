// Entry: node server.js <typescript|index> [root] [token]
// typescript: a proxy in front of typescript-language-server (TABHAN_TS_UPSTREAM holds its launch as JSON) that
//   answers definition, hover and references for Medusa names and forwards everything else; a server of its own
//   (those three requests only) when that program is not installed.
// index: builds the index once, writes items.json and ends. The plugin runs it when a command needs the file and no
//   server is running.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const { reader, frame } = require("./rpc");
const { applyChanges, toPath } = require("./text");
const { Index } = require("./index");
const { targetAt, lexOf, stringTargetAt, importTargetAt } = require("./cursor");
const { Framework } = require("./framework");
const nav = require("./jsnav");
const lookup = require("./lookup");
const { items } = require("./items");
const { diagnosticsFor } = require("./diagnostics");
const { STEP_LINE } = require("./extract");
const { MAX_LINE } = require("./files");

const mode = process.argv[2] || "typescript";
const out = process.stdout;
const send = (msg) => out.write(frame(msg));
const NAME = process.env.TABHAN_PLUGIN || "tabhan-typescript";
const log = (m) => process.stderr.write("[" + NAME + " " + mode + "] " + m + "\n");
const docs = new Map(); // uri -> text
const docInfo = new Map(); // uri -> {languageId, version}
let index = null;
let fw = null; // the Symfony/Oro pack: what tabhan-oro and tabhan-symfony wrote for JavaScript

// The storage folder: this script's. The side files below are for the plugin's commands.
const storage = path.dirname(process.argv[1] || ".");

function writeFile(name, text) {
  const file = path.join(storage, name);
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
async function writeFileLater(name, text) {
  const file = path.join(storage, name);
  const tmp = file + "." + process.pid + ".tmp";
  await fs.promises.writeFile(tmp, text);
  await fs.promises.rename(tmp, file);
}

// Several servers (one per language) share the storage folder and hold the same index: one of them writes the
// side files. It holds the lease, the file "writer" with its process id, which it renews every 30 s; another
// server takes it over when that process is gone or the lease is 90 s old.
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
let leaseTimer = null;
function holdsLease() {
  const file = path.join(storage, "writer");
  let pid = 0, age = Infinity;
  try { pid = Number(fs.readFileSync(file, "utf8")); age = Date.now() - fs.statSync(file).mtimeMs; } catch (e) { /* none yet */ }
  if (pid !== process.pid && pid && age < 90000 && pidAlive(pid)) return false;
  if (pid === process.pid && age < 30000) return true;
  try { writeFile("writer", String(process.pid)); } catch (e) { return false; }
  if (!leaseTimer) {
    leaseTimer = setInterval(() => { try { holdsLease(); } catch (e) { /* next time */ } }, 30000);
    leaseTimer.unref();
    process.on("exit", () => {
      try { if (Number(fs.readFileSync(file, "utf8")) === process.pid) fs.unlinkSync(file); } catch (e) { /* gone */ }
    });
  }
  try { return Number(fs.readFileSync(file, "utf8")) === process.pid; } catch (e) { return false; }
}

// items.json for Go to Medusa Definition: written by the server that holds the lease, about a second after the
// index changed (and at once with force, after a build the plugin asked for).
let sideTimer = null, sideRun = Promise.resolve(), writtenGen = -1;
function writeSide(force) {
  clearTimeout(sideTimer);
  sideRun = sideRun.then(async () => {
    if (!index || !index.isReady || (!force && !holdsLease())) return;
    if (!force && writtenGen === index.gen && fs.existsSync(path.join(storage, "items.json"))) return;
    try {
      const gen = index.gen;
      await writeFileLater("items.json", JSON.stringify(items(index.resolved(), index.root)));
      writtenGen = gen;
    } catch (e) { log("cannot write items.json: " + (e && e.message)); }
  });
  return sideRun;
}
function writeSoon() {
  clearTimeout(sideTimer);
  sideTimer = setTimeout(() => writeSide(false), 1000);
}

// ---- Diagnostics ----
// Our warnings for the open files, published with the upstream server's own for the same file (Mayoi keeps one list per
// server and file, so the two are sent as one). Off with TABHAN_TS_DIAGNOSTICS=0 (the plugin's setting).
const wantDiagnostics = process.env.TABHAN_TS_DIAGNOSTICS !== "0";
const upDiags = new Map(); // uri -> the upstream's last publishDiagnostics params
const oursDiags = new Map(); // uri -> our diagnostics last published
let diagTimer = null;
function publishDiagnostics(uri) {
  const up = upDiags.get(uri);
  const params = Object.assign({}, up || {}, { uri, diagnostics: ((up && up.diagnostics) || []).concat(oursDiags.get(uri) || []) });
  send({ method: "textDocument/publishDiagnostics", params });
}
function refreshDiagnostics() {
  if (!wantDiagnostics || !index || !index.isReady) return;
  const R = index.resolved();
  for (const uri of docs.keys()) {
    const file = toPath(uri);
    if (!file || /\.feature$/i.test(file) || !index.isProjectFile(file)) continue;
    let list = [];
    try { list = diagnosticsFor(R, index, file); } catch (e) { log(String(e && e.stack || e)); }
    const had = oursDiags.get(uri) || [];
    if (JSON.stringify(had) === JSON.stringify(list)) continue;
    if (list.length) oursDiags.set(uri, list); else oursDiags.delete(uri);
    publishDiagnostics(uri);
  }
}
function diagSoon() {
  if (!wantDiagnostics) return;
  clearTimeout(diagTimer);
  diagTimer = setTimeout(refreshDiagnostics, 300);
  if (diagTimer.unref) diagTimer.unref();
}
// The upstream's own diagnostics of a file: forwarded as they are, or with ours added.
function fromUpstreamDiagnostics(params) {
  if (!params || !params.uri) return false;
  upDiags.set(params.uri, params);
  if (!(oursDiags.get(params.uri) || []).length) return false;
  publishDiagnostics(params.uri);
  return true;
}

// Reading the files leaves garbage: collected in a pause between requests (node --expose-gc).
function tidy() {
  if (typeof global.gc !== "function") return;
  setTimeout(() => { try { global.gc(); } catch (e) { /* not this time */ } }, 300).unref();
}

// A save in one server is news for the others: the file "changed" in the storage folder names the saved file,
// and every server reads that file again.
let savedCount = 0, changedSeen = "";
function tellSaved(file) {
  try { writeFile("changed", process.pid + " " + (++savedCount) + " " + (file || "")); } catch (e) { /* the others find out later */ }
}
function checkChanged() {
  let text = "";
  try { text = fs.readFileSync(path.join(storage, "changed"), "utf8"); } catch (e) { return; }
  if (text === changedSeen) return;
  changedSeen = text;
  const at = text.indexOf(" "), at2 = text.indexOf(" ", at + 1);
  if (!index || at < 0 || at2 < 0 || Number(text.slice(0, at)) === process.pid) return;
  const file = text.slice(at2 + 1);
  if (file && !docs.has(require("./text").toUri(file))) index.saved(file);
}

// The Rebuild Index command writes a new token to the "reindex" file of the storage folder (a plugin command
// cannot send a server a message). Every server answers with the token in reindex.ack and builds its index from
// nothing, answering from the old one meanwhile; the one that holds the lease then writes items.json and the
// token to reindex.done ("<token>", or "<token> fail <message>").
let reindexSeen = null, reindexing = Promise.resolve();
function readToken() { try { return fs.readFileSync(path.join(storage, "reindex"), "utf8").trim(); } catch (e) { return ""; } }
function checkReindex() {
  const token = readToken();
  if (!token || token === reindexSeen) return;
  reindexSeen = token;
  try { writeFile("reindex.ack", token); } catch (e) { log(e.message); }
  reindexing = reindexing.then(() => rebuild(token));
}
async function rebuild(token) {
  let failed = "";
  try {
    log("rebuilding the index");
    await index.rebuildAll();
  } catch (e) { failed = String(e && e.message || e); log("rebuild failed: " + (e && e.stack || e)); }
  if (holdsLease()) {
    try { await writeSide(true); } catch (e) { failed = failed || String(e && e.message || e); }
    try { writeFile("reindex.done", failed ? token + " fail " + failed.split("\n")[0] : token); } catch (e) { log(e.message); }
  }
  tidy();
}
function watchStorage() {
  reindexSeen = readToken(); // a token from before this server started is not for it
  try { changedSeen = fs.readFileSync(path.join(storage, "changed"), "utf8"); } catch (e) { /* none */ }
  let timer = null;
  const check = () => { checkReindex(); checkChanged(); };
  const soon = () => { clearTimeout(timer); timer = setTimeout(check, 100); };
  // The folder, not the file: editors replace the file. Polling covers file systems without events.
  try { fs.watch(storage, (ev, name) => { if (!name || String(name) === "reindex" || String(name) === "changed") soon(); }).on("error", () => {}); } catch (e) { /* polling only */ }
  setInterval(check, 2000).unref();
}

function startIndex(rootUri, rootPath) {
  const root = rootPath || toPath(rootUri || "") || process.cwd();
  if (index) return undefined;
  const t = Date.now();
  index = new Index(root, log);
  fw = new Framework(root, log);
  index.onChange = () => { writeSoon(); diagSoon(); };
  if (mode !== "index") watchStorage();
  return index.build().then((s) => {
    log("indexed " + JSON.stringify(s.counts) + " from " + s.packages + " package(s), " + s.projectFiles + " source and " + s.coreFiles + " framework files in " + (Date.now() - t) + " ms");
    if (mode !== "index") { writeSoon(); diagSoon(); setTimeout(tidy, 500).unref(); }
  }, (e) => log("index failed: " + (e && e.stack || e)));
}

// How long a request waits for an index that is still building before it is answered without it (the proxy: with
// the upstream server's answer alone).
// Feature files have no upstream answer to fall back on, so they wait longer (still well under Mayoi's 5 s).
const INDEX_WAIT = { own: 1200, proxy: 700, feature: 3000 };
const delay = (ms, v) => new Promise((r) => { const t = setTimeout(() => r(v), ms); if (t.unref) t.unref(); });
const proxied = mode === "typescript" && !!process.env.TABHAN_TS_UPSTREAM;

function lineLength(text, line) {
  let a = 0;
  for (let i = 0; i < line && a >= 0; i++) a = text.indexOf("\n", a) + 1 || -1;
  if (a < 0) return 0;
  const b = text.indexOf("\n", a);
  return (b < 0 ? text.length : b) - a;
}

// Whether the cursor could be on a Medusa name at all: in a string, or next to a dot. Before the index is
// there, only such a request waits for it.
function plausible(text, pos, file) {
  const lines = text.split("\n");
  if (/\.feature$/i.test(file || "")) return STEP_LINE.test(lines[pos.line] || "");
  const { strings } = lexOf(text);
  const line = lines[pos.line] || "";
  const here = lines.slice(0, pos.line).reduce((n, l) => n + l.length + 1, 0) + pos.character;
  return strings.some((s) => s.start < here && here <= s.end) || /[.]\s*\w*$/.test(line.slice(0, pos.character)) || /^\w*\s*[.]/.test(line.slice(pos.character));
}

// The target under the cursor: {t, R, file}, or {t: null}. Module names, routes and translation keys need no index
// (R is null then); names the index knows wait for it, as far as the request may (INDEX_WAIT).
async function target(params) {
  const text = docs.get(params.textDocument.uri);
  if (text === undefined || !index) return { t: null };
  const file = toPath(params.textDocument.uri);
  if (lineLength(text, params.position.line) > MAX_LINE) return { t: null };
  const feature = /\.feature$/i.test(file || "");
  const quiet = (t) => ({ t, R: null, file });
  if (!feature) {
    let t = null;
    try { t = stringTargetAt(text, params.position, file, fw.active()); } catch (e) { log(String(e && e.stack || e)); }
    if (t) return quiet(t);
  }
  const imported = () => {
    if (feature) return null;
    try { return importTargetAt(text, params.position, file); } catch (e) { log(String(e && e.stack || e)); return null; }
  };
  if (!index.isReady) {
    // A file the index has no names for (a project without Medusa or test code), or a place that cannot hold one: no wait.
    if (!feature && (!index.mayName(file) || (proxied && !plausible(text, params.position, file)))) return quiet(imported());
    await Promise.race([index.build().catch(() => {}), delay(feature ? INDEX_WAIT.feature : proxied ? INDEX_WAIT.proxy : INDEX_WAIT.own)]);
    if (!index.isReady) return quiet(imported());
  }
  const R = index.resolved();
  let t = null;
  try { t = targetAt(text, params.position, file, R); } catch (e) { log(String(e && e.stack || e)); }
  return { t: t || imported(), R, file };
}

// Changes of an open project file reach the index after a pause in the typing.
const dirty = new Map();
function trackDocument(m) {
  const p = m.params || {};
  const td = p.textDocument || {};
  if (m.method === "textDocument/didOpen") { docs.set(td.uri, td.text); docInfo.set(td.uri, { languageId: td.languageId, version: td.version }); diagSoon(); }
  else if (m.method === "textDocument/didChange" && docs.has(td.uri)) {
    docs.set(td.uri, applyChanges(docs.get(td.uri), p.contentChanges));
    const file = toPath(td.uri);
    if (index && file && index.isProjectFile(file)) {
      clearTimeout(dirty.get(td.uri));
      dirty.set(td.uri, setTimeout(() => { dirty.delete(td.uri); if (docs.has(td.uri)) index.update(file, docs.get(td.uri)); }, 600));
    }
  } else if (m.method === "textDocument/didClose") {
    docs.delete(td.uri);
    docInfo.delete(td.uri);
    if (oursDiags.delete(td.uri)) publishDiagnostics(td.uri);
    upDiags.delete(td.uri);
  }
  else return;
  if (docInfo.has(td.uri) && td.version !== undefined) docInfo.get(td.uri).version = td.version;
}

function onSave(m) {
  const file = toPath(((m.params || {}).textDocument || {}).uri || "");
  if (!index || !file) return;
  index.saved(file);
  tellSaved(file);
}

// ---- Our part of an answer ----
// null, or {result, alone} (ours stands without the upstream's) or {result, join(r)} (how it joins the upstream's response r).
const asLocations = (list) => list.map(lookup.toLocation);
async function ours(m) {
  const { t, R, file } = await target(m.params);
  if (!t) return null;
  const ctx = { root: index.root, fw, file };
  const node = t.kind === "jsModule" ? nav.moduleOf(index.root, fw, t.name, file) : null;
  // Node's rules are the upstream's too: for a module name they decided, and for a name an import gave, its answer
  // wins and ours is for when it has none (for an imported name: or when it stops at the import in this file).
  const upstreamFirst = t.kind === "jsImport" || (t.kind === "jsModule" && !!node && !node.own);
  if (m.method === "textDocument/definition") {
    const locs = lookup.definitions(R, t, ctx);
    if (!locs.length) return null;
    if (upstreamFirst) {
      const mine = asLocations(locs);
      return { result: mine, join: (r) => {
        const got = r.error || !r.result ? [] : [].concat(r.result);
        const stuck = (l) => t.kind === "jsImport" && (l.uri || l.targetUri) === m.params.textDocument.uri
          && ((l.targetSelectionRange || l.range).start.line >= t.line && (l.targetSelectionRange || l.range).start.line <= t.endLine);
        return got.length && !got.every(stuck) ? r : { id: m.id, result: mine };
      } };
    }
    return { result: asLocations(locs), alone: true };
  }
  if (m.method === "textDocument/hover") {
    const v = lookup.hover(R, t, ctx);
    if (!v) return null;
    const mine = { contents: { kind: "markdown", value: v } };
    return { result: mine, join: (r) => {
      const res = r.result;
      if (r.error || !res) return { id: m.id, result: mine };
      // The language server explains an imported name better than the line of its module does.
      if (t.kind === "jsImport") return r;
      const fence = (x) => (typeof x === "string" ? x : x && x.language ? "```" + x.language + "\n" + x.value + "\n```" : (x && x.value) || "");
      const c = res.contents;
      const prev = Array.isArray(c) ? c.map(fence).join("\n\n") : fence(c);
      if (!prev) return { id: m.id, result: Object.assign({}, res, mine) };
      const value = t.kind === "jsModule" ? prev + "\n\n---\n\n" + v : v + "\n\n---\n\n" + prev;
      return { id: m.id, result: Object.assign({}, res, { contents: { kind: "markdown", value } }) };
    } };
  }
  // Routes and keys need no index for definitions, but their references list the call sites the index holds.
  let RR = R;
  if (!RR && (t.kind === "route" || t.kind === "trans")) {
    if (!index.isReady) await Promise.race([index.build().catch(() => {}), delay(proxied ? INDEX_WAIT.proxy : INDEX_WAIT.own)]);
    RR = index.isReady ? index.resolved() : null;
  }
  const extra = asLocations(lookup.references(RR, t, ctx));
  if (!extra.length) return null;
  const key = (l) => l.uri + ":" + l.range.start.line + ":" + l.range.start.character;
  return { result: extra, join: (r) => {
    const got = r.error || !r.result ? [] : [].concat(r.result);
    const seen = new Set(got.map(key));
    return { id: m.id, result: got.concat(extra.filter((l) => !seen.has(key(l)))) };
  } };
}

const key = (id) => JSON.stringify(id);
const CANCELLED = -32800; // LSP RequestCancelled
const OURS = new Set(["textDocument/definition", "textDocument/hover", "textDocument/references"]);

// ---- No typescript-language-server: definition, hover and references only ----
function serve() {
  log("typescript-language-server not found: Medusa names only (npm install -g typescript-language-server typescript@5)");
  const cancels = new Map();
  process.stdout.on("error", () => process.exit(0)); // the editor is gone
  reader(process.stdin, (m) => {
    if (!m) return;
    if (m.method === "exit") process.exit(0);
    if (m.method === "$/cancelRequest") {
      const c = cancels.get(key((m.params || {}).id));
      if (c) c();
      return;
    }
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave") onSave(m);
      return;
    }
    if (!m.method) return;
    const k = key(m.id);
    const cancelled = new Promise((res, rej) => cancels.set(k, () => rej(Object.assign(new Error("cancelled"), { code: CANCELLED }))));
    const handle = async () => {
      switch (m.method) {
        case "initialize":
          startIndex(m.params.rootUri, process.argv[3] || m.params.rootPath);
          return { capabilities: { textDocumentSync: { openClose: true, change: 1, save: { includeText: false } },
            definitionProvider: true, hoverProvider: true, referencesProvider: true }, serverInfo: { name: NAME + "-" + mode } };
        case "shutdown": return null;
        default: {
          if (!OURS.has(m.method)) throw Object.assign(new Error("unhandled " + m.method), { code: -32601 });
          const plan = await ours(m);
          if (!plan) return m.method === "textDocument/hover" ? null : [];
          if (plan.alone) return plan.result;
          return plan.join({ id: m.id, result: null }).result;
        }
      }
    };
    Promise.race([handle(), cancelled]).then((result) => send({ id: m.id, result: result === undefined ? null : result }),
      (e) => send({ id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } })).then(() => cancels.delete(k));
  });
}

// ---- Proxy ----
// Every message goes on to the upstream server at once, in the order it came. For definition, hover and references
// our own answer is worked out beside it and joined with the upstream's when that arrives. Nothing waits behind the
// index or another request.
const UP_WAIT = 2500; // with an answer of ours, how long the upstream's is waited for
const OURS_WAIT = 3000; // how long ours may take once the upstream has answered

function proxy() {
  let up;
  try { up = JSON.parse(process.env.TABHAN_TS_UPSTREAM || "null"); } catch (e) { up = null; }
  if (!up || !up.command) { log("no upstream server given"); process.exit(2); }
  const pending = new Map(); // request id (as JSON) -> state
  let child = null, running = false, restarted = 0, closing = false;
  let initRaw = null, initId, initializedRaw = null, swallow = null;
  const own = new Set(); // documents only this server serves (Gherkin feature files): the upstream is told nothing of them
  process.stdout.on("error", () => process.exit(0)); // the editor is gone

  const toUp = (raw) => {
    if (!running) return;
    try { child.stdin.write(raw); } catch (e) { log("cannot write to " + up.command + ": " + e.message); }
  };
  const gone = () => ({ code: -32603, message: path.basename(up.command) + " is not running" });

  function answer(p, msg, raw) {
    if (p.done) return;
    p.done = true;
    clearTimeout(p.timer);
    if (p.replied) pending.delete(p.key);
    if (raw) out.write(raw); else send(msg);
  }
  async function finish(p, r, raw) {
    p.replied = true;
    if (p.done) { pending.delete(p.key); return; }
    const plan = p.ours ? await Promise.race([p.ours, delay(Math.max(0, p.at + OURS_WAIT - Date.now()), null)]) : null;
    pending.delete(p.key);
    if (!plan) return answer(p, r, raw);
    let msg;
    try { msg = plan.alone ? { id: p.id, result: plan.result } : plan.join(r); } catch (e) { log(String(e && e.stack || e)); return answer(p, r, raw); }
    return answer(p, msg, msg === r ? raw : null);
  }

  function start() {
    // On Windows an npm program is a .cmd file, which only a shell starts (the quotes keep a path with spaces whole).
    const bat = process.platform === "win32" && /\.(cmd|bat)$/i.test(up.command);
    child = cp.spawn(bat ? '"' + up.command + '"' : up.command, up.args || [], { env: Object.assign({}, process.env, up.env || {}), stdio: ["pipe", "pipe", "inherit"], shell: bat });
    running = true;
    const me = child;
    child.on("error", (e) => {
      log("cannot start " + up.command + ": " + e.message);
      if (!restarted) process.exit(127);
      if (child === me) stopped(null);
    });
    child.on("exit", (code) => { if (child === me) stopped(code); });
    child.stdin.on("error", (e) => log("cannot write to " + up.command + ": " + e.message));
    reader(child.stdout, (m, raw) => {
      if (child !== me) return;
      if (m && m.method === "textDocument/publishDiagnostics" && wantDiagnostics && fromUpstreamDiagnostics(m.params)) return;
      if (m && m.id !== undefined && !m.method) {
        const k = key(m.id);
        if (swallow === k) { swallow = null; return; } // the answer to the initialize sent again
        const p = pending.get(k);
        if (p) { finish(p, m, raw).catch((e) => log(String(e && e.stack || e))); return; }
      }
      out.write(raw);
    });
  }

  // The upstream server ended. Open requests get our answer or an error; it is started again once (again after
  // ten minutes of running), with the documents that are open.
  function stopped(code) {
    if (!running) return;
    running = false;
    if (closing) process.exit(code === null ? 1 : code);
    for (const p of [...pending.values()]) finish(p, { id: p.id, error: gone() }).catch((e) => log(String(e)));
    if (restarted && Date.now() - restarted < 600000) {
      log(up.command + " ended again (" + (code === null ? "killed" : "code " + code) + "): only " + NAME + "'s own answers from here on; restart the editor's language server to get it back");
      return;
    }
    log(up.command + " ended (" + (code === null ? "killed" : "code " + code) + "): starting it again");
    restarted = Date.now();
    start();
    if (!initRaw) return;
    swallow = key(initId);
    toUp(initRaw);
    if (initializedRaw) toUp(initializedRaw);
    for (const [uri, text] of docs) {
      if (own.has(uri)) continue;
      const d = docInfo.get(uri) || {};
      toUp(frame({ method: "textDocument/didOpen", params: { textDocument: { uri, languageId: d.languageId || "typescript", version: d.version || 1, text } } }));
    }
  }

  start();
  reader(process.stdin, (m, raw) => {
    try { fromClient(m, raw); } catch (e) { log(String(e && e.stack || e)); }
  });
  function fromClient(m, raw) {
    if (!m) return toUp(raw);
    if (m.method === "initialize") { initRaw = raw; initId = m.id; startIndex(m.params.rootUri, process.argv[3] || m.params.rootPath); }
    if (m.method === "initialized") initializedRaw = raw;
    if (m.method === "shutdown" || m.method === "exit") closing = true;
    const doc = m.params && m.params.textDocument;
    if (m.method === "textDocument/didOpen" && doc && (doc.languageId === "gherkin" || /\.feature$/i.test(doc.uri || ""))) own.add(doc.uri);
    const mine = !!(doc && doc.uri && own.has(doc.uri));
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave") onSave(m);
      if (m.method === "textDocument/didClose" && mine) own.delete(doc.uri);
      if (mine) return undefined;
      if (m.method === "$/cancelRequest") {
        // Answered here at once, with ours when there is one; the upstream's answer is dropped.
        const p = pending.get(key((m.params || {}).id));
        if (p && !p.done) {
          Promise.race([p.ours || null, delay(0, null)]).then((plan) => answer(p, plan && plan.result !== undefined && plan.alone
            ? { id: p.id, result: plan.result } : { id: p.id, error: { code: CANCELLED, message: "cancelled" } }));
        }
      }
      if (m.method === "exit" && !running) process.exit(0);
      return toUp(raw);
    }
    if (m.id === undefined || !m.method) return toUp(raw); // a response to the upstream's request
    if (mine) {
      // A feature file: ours alone, the upstream does not know it.
      Promise.resolve(OURS.has(m.method) ? ours(m).catch((e) => { log(String(e && e.stack || e)); return null; }) : null).then((plan) => {
        const none = OURS.has(m.method) && m.method !== "textDocument/hover" ? [] : null;
        send({ id: m.id, result: plan ? (plan.alone ? plan.result : plan.join({ id: m.id, result: null }).result) : none });
      });
      return undefined;
    }
    const p = { key: key(m.id), id: m.id, at: Date.now(), ours: null, done: false, replied: false, timer: null };
    pending.set(p.key, p);
    if (OURS.has(m.method)) {
      p.ours = ours(m).catch((e) => { log(String(e && e.stack || e)); return null; });
      // Ours that stands alone is the answer as soon as it is there; any other of ours answers when the upstream
      // takes too long.
      p.ours.then((plan) => {
        if (!plan || p.done) return;
        if (plan.alone) return answer(p, { id: p.id, result: plan.result });
        p.timer = setTimeout(() => answer(p, plan.join({ id: p.id, result: null })), Math.max(0, p.at + UP_WAIT - Date.now()));
        return undefined;
      });
    }
    if (!running) {
      const none = m.method === "shutdown" || OURS.has(m.method);
      finish(p, none ? { id: m.id, result: null } : { id: m.id, error: gone() }).catch((e) => log(String(e)));
      return undefined;
    }
    if (pending.size > 500) for (const [k, q] of pending) if (q.done && Date.now() - q.at > 60000) pending.delete(k);
    return toUp(raw);
  }
  process.stdin.on("end", () => { closing = true; if (running) child.stdin.end(); else process.exit(0); });
}

function once() {
  const token = process.argv[4];
  startIndex(null, process.argv[3]).then(() => writeSide(true)).then(() => {
    if (token) { writeFile("reindex.ack", token); writeFile("reindex.done", token); }
    process.exit(0);
  }, (e) => { log(String(e && e.stack || e)); process.exit(1); });
}

if (mode === "index") once(); else if (proxied) proxy(); else serve();
