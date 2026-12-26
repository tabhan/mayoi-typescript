// Mayoi language-server resolver of the plugin (PLUGIN_NAME), run as `node -e <this> <typescript|index>` by
// src/launch.sh on the folder's machine. scripts/build.mjs sets SERVER (the bundled src/server, brotli and base64)
// and SERVER_HASH before this text. Reads {root, settings} on stdin and prints one JSON launch description. Must not
// contain a dollar sign followed by a brace: Mayoi would substitute it as a setting reference.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const zlib = require("zlib");

function git(root, args) {
  try {
    return cp.execFileSync("git", ["-C", root].concat(args), { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000 });
  } catch (e) {
    return null;
  }
}

// Adds the storage folder to the repository's own exclude file (worktree-safe), once.
function addCacheExclude(root, storage) {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  const out = git(root, ["rev-parse", "--git-path", "info/exclude"]);
  if (top === null || out === null) return;
  const rel = path.relative(fs.realpathSync(top.trim()), fs.realpathSync(storage));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return;
  const file = path.resolve(root, out.trim());
  const line = "/" + rel.split(path.sep).join("/") + "/";
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { /* not there yet */ }
  if (text.split(/\r?\n/).includes(line)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, (text && !text.endsWith("\n") ? "\n" : "") + line + "\n");
  } catch (e) { /* read-only repository */ }
}

// Writes the server script once per version into the storage folder.
function serverFile(storage) {
  const file = path.join(storage, "server-" + SERVER_HASH + ".js");
  if (fs.existsSync(file)) return file;
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, zlib.brotliDecompressSync(Buffer.from(SERVER, "base64")));
  fs.renameSync(tmp, file);
  for (const f of fs.readdirSync(storage)) {
    if (/^server-\w+\.js$/.test(f) && path.join(storage, f) !== file) try { fs.unlinkSync(path.join(storage, f)); } catch (e) { /* in use */ }
  }
  return file;
}

// typescript-language-server behind the server when it is installed; without it the server answers Medusa names alone.
function upstream(launch, opt, env) {
  const nodeDir = path.dirname(process.execPath);
  const dirs = [nodeDir].concat((env.PATH || "").split(path.delimiter)).filter(Boolean);
  const name = opt("path", "typescript-language-server");
  // On Windows an npm program is name.cmd: the PATHEXT extensions count.
  const exts = process.platform === "win32" ? [""].concat((env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)) : [""];
  const paths = (name.includes("/") || name.includes("\\") ? [name] : dirs.map((d) => path.join(d, name))).flatMap((p) => exts.map((e) => p + e));
  const found = paths.find((p) => {
    try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch (e) { return false; }
  });
  if (!found) return;
  // Its `#!/usr/bin/env node` line needs node's folder on the PATH.
  const up = { command: found, args: opt("args", ["--stdio"]), env: { PATH: dirs.join(path.delimiter) } };
  launch.env.TABHAN_TS_UPSTREAM = JSON.stringify(up);
  const tsserver = opt("tsserverPath", "");
  if (tsserver) launch.initializationOptions = { tsserver: { path: tsserver } };
}

// The setting "active" for the folder: "automatic", "on" or "off"; the folder's .mayoi/settings.json goes first
// (Mayoi takes no plugin setting from it, and reads no settings of an SSH folder).
function folderMode(root, settings) {
  let value = settings.active;
  try {
    const set = JSON.parse(fs.readFileSync(path.join(root, ".mayoi", "settings.json"), "utf8")).plugins[PLUGIN_NAME].active;
    if (set) value = set;
  } catch (e) { /* the folder chooses nothing */ }
  return value === "on" || value === "off" ? value : "automatic";
}

// A language server that knows nothing, where the plugin is off: Mayoi starts a server for every file of its
// language, and reports one that does not start.
function idle() {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const head = buffer.indexOf("\r\n\r\n");
      if (head < 0) return;
      const end = head + 4 + Number(/Content-Length: *([0-9]+)/i.exec(buffer.subarray(0, head).toString())[1]);
      if (buffer.length < end) return;
      const message = JSON.parse(buffer.subarray(head + 4, end).toString());
      buffer = buffer.subarray(end);
      if (message.method === "exit") process.exit(0);
      if (message.id === undefined || !message.method) continue;
      const body = JSON.stringify({ jsonrpc: "2.0", id: message.id, result: message.method === "initialize" ? { capabilities: {} } : null });
      process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body);
    }
  });
}

// The folder of the project below root: root itself when it has one of these files, else the first subfolder, two
// deep at most, with a package.json or composer.json ("" for root and for none). Packages are not looked into.
function appFolder(root) {
  const has = (dir, names) => names.some((n) => fs.existsSync(path.join(root, dir, n)));
  if (has("", ["package.json", "pnpm-workspace.yaml", "composer.json"])) return "";
  let level = [""];
  for (let depth = 1; depth <= 2; depth++) {
    const next = [];
    for (const dir of level) {
      let entries = [];
      try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch (e) { /* unreadable */ }
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith(".") && !["node_modules", "vendor", "var", "public"].includes(e.name)) {
          next.push(dir ? dir + "/" + e.name : e.name);
        }
      }
    }
    level = next.sort();
    const found = level.find((dir) => has(dir, ["package.json", "composer.json"]));
    if (found) return found;
  }
  return "";
}

function resolveServer(input, env, mode) {
  const root = input.root || process.cwd(); // index: the plugin runs it in the folder
  const settings = Object.assign({}, input.settings || {});
  const opt = (k, d) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? d : settings[k]);
  if (folderMode(root, settings) === "off") {
    return { command: process.execPath, args: ["-e", mode === "index" ? "" : "(" + idle + ")()"] };
  }
  const folder = path.join(root, appFolder(root));
  settings.storagePath = opt("storagePath", ".mayoi/" + PLUGIN_NAME);
  const storage = path.resolve(folder, settings.storagePath);
  fs.mkdirSync(storage, { recursive: true });
  const file = serverFile(storage);
  // A small young generation: the index is read once and kept; the server collects once what reading left (gc).
  const args = ["--max-semi-space-size=4", "--expose-gc", file, mode, folder];
  if (opt("autoExcludeCache", true)) addCacheExclude(folder, storage);
  const launch = { command: process.execPath, args, env: { TABHAN_PLUGIN: PLUGIN_NAME } };
  if (opt("diagnostics", true) === false) launch.env.TABHAN_TS_DIAGNOSTICS = "0";
  if (mode === "typescript") upstream(launch, opt, env);
  return launch;
}

let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { data += c; });
process.stdin.on("end", () => {
  const mode = process.argv[1] || "typescript";
  process.stdout.write(JSON.stringify(resolveServer(JSON.parse(data || "{}"), process.env, mode)));
});
