// The Medusa index: what the project's source (every workspace package that depends on @medusajs) and the
// framework's own compiled code in node_modules say about events, workflows, hooks, routes, container keys
// and admin widget zones. Built from files only; nothing of the project is run.
"use strict";
const fs = require("fs");
const path = require("path");
const { each, pacer, readStat, readText } = require("./files");
const { extract } = require("./extract");
const bdd = require("./bdd");
const { subpathImport } = require("./js");

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const FEATURE = /\.feature$/;
const SKIP_DIRS = new Set(["node_modules", ".git", ".medusa", "dist", "build", ".next", "coverage", ".turbo", ".mayoi"]);
const ACTIONS = ["created", "updated", "deleted", "restored", "attached", "detached"];
const DISK = Symbol("disk");
// JavaScript of a Symfony/Oro project whose routing.generate() and __() calls are indexed: bundles' public folders and assets/.
const SITE_PATH = /(?:^|[\\/])Resources[\\/]public[\\/]|^assets[\\/]/;
const SITE_SKIP = new Set(["node_modules", "vendor", "var", "dist", "build", "coverage"]);
const CORE_WALK = new Set(["core-flows", "medusa", "utils"]);

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
const kebab = (s) => snake(s).toLowerCase().replace(/_/g, "-");

// ---- Workspace discovery ----

// The facts in file order: files are read in parallel, so the map's order changes from build to build.
function ordered(index) {
  return [...index.facts.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

function readJson(file) {
  const t = readText(file);
  if (t === null) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}

// The package globs of a pnpm-workspace.yaml (a list under "packages:"), without a YAML parser.
function pnpmGlobs(text) {
  const out = [];
  let inPackages = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^packages\s*:/.test(line)) { inPackages = true; continue; }
    if (inPackages) {
      const m = /^\s*-\s*["']?([^"'#\s]+)["']?/.exec(line);
      if (m) out.push(m[1]);
      else if (/^\S/.test(line) && line.trim()) inPackages = false;
    }
  }
  return out;
}

// Folders of root that a glob (with * and ** segments) names.
function expand(root, glob) {
  const segs = glob.replace(/^\.\//, "").replace(/\/+$/, "").split("/");
  let dirs = [root];
  for (const seg of segs) {
    const next = [];
    for (const d of dirs) {
      if (seg === "**") {
        const walk = (x, depth) => {
          next.push(x);
          if (depth >= 4) return;
          for (const e of subdirs(x)) walk(path.join(x, e), depth + 1);
        };
        walk(d, 0);
      } else if (seg.includes("*")) {
        const re = new RegExp("^" + seg.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
        for (const e of subdirs(d)) if (re.test(e)) next.push(path.join(d, e));
      } else {
        next.push(path.join(d, seg));
      }
    }
    dirs = next;
  }
  return dirs;
}
function subdirs(d) {
  try {
    return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".")).map((e) => e.name);
  } catch (e) { return []; }
}

const DEP_KEYS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const depNames = (j) => (j ? DEP_KEYS.flatMap((k) => Object.keys(j[k] || {})) : []);
// What a package works with, from its dependencies.
const markersOf = (j) => {
  const names = depNames(j);
  return {
    medusa: names.some((n) => n.startsWith("@medusajs/")),
    payload: names.some((n) => n === "payload" || n.startsWith("@payloadcms/")),
    puck: names.some((n) => n === "@measured/puck" || n.startsWith("@puckeditor/")),
    bdd: names.some((n) => n === "playwright-bdd" || n === "@cucumber/cucumber"),
  };
};

// The packages of the project that the plugin indexes: [{dir, src, name, ...the flags of markersOf}] (src: its source folder).
function discover(root) {
  const candidates = new Set([root]);
  const ws = readText(path.join(root, "pnpm-workspace.yaml"));
  let globs = ws ? pnpmGlobs(ws) : [];
  const rootJson = readJson(path.join(root, "package.json"));
  if (rootJson && rootJson.workspaces) globs = globs.concat(Array.isArray(rootJson.workspaces) ? rootJson.workspaces : rootJson.workspaces.packages || []);
  for (const g of globs) {
    if (g.startsWith("!")) continue;
    for (const d of expand(root, g)) candidates.add(d);
  }
  const all = [];
  for (const dir of candidates) {
    const j = readJson(path.join(dir, "package.json"));
    if (!j) continue;
    const src = path.join(dir, "src");
    let hasSrc = false;
    try { hasSrc = fs.statSync(src).isDirectory(); } catch (e) { /* no src */ }
    if (hasSrc) all.push(Object.assign({ dir, src, name: j.name || "", deps: depNames(j) }, markersOf(j)));
  }
  // The packages with code the plugin knows, and the workspace packages they depend on (the constants that those
  // import live there).
  const out = all.filter((p) => p.medusa || p.payload || p.puck || p.bdd);
  const names = new Map(all.filter((p) => p.name).map((p) => [p.name, p]));
  for (let i = 0; i < out.length; i++) {
    for (const d of out[i].deps) {
      const p = names.get(d);
      if (p && !out.includes(p)) out.push(p);
    }
  }
  return out.map((p) => { const { deps, ...rest } = p; return rest; });
}

// The real folders of the installed @medusajs packages, as the project's packages see them.
function corePackages(root, pkgs) {
  const seen = new Map();
  for (const base of [root].concat(pkgs.map((p) => p.dir))) {
    const dir = path.join(base, "node_modules", "@medusajs");
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { continue; }
    for (const n of names) {
      let real;
      try { real = fs.realpathSync(path.join(dir, n)); } catch (e) { continue; }
      if (!seen.has(real)) seen.set(real, n);
    }
  }
  return [...seen].map(([dir, name]) => ({ dir, name }));
}

async function walk(dir, ok) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) stack.push(path.join(d, e.name)); }
      else if (e.isFile() && ok(e.name)) out.push(path.join(d, e.name));
    }
  }
  return out;
}

// The URL of a route file (…/api/store/[id]/route.ts) from the api folder, or null.
function routeUrl(apiDir, file) {
  if (!/^route\.[cm]?[jt]s$/.test(path.basename(file))) return null;
  const rel = path.relative(apiDir, path.dirname(file));
  if (rel.startsWith("..")) return null;
  const segs = rel.split(path.sep).filter(Boolean).filter((s) => !/^\(.*\)$/.test(s))
    .map((s) => (/^\[\.\.\.(.+)\]$/.test(s) ? "*" : /^\[(.+)\]$/.test(s) ? ":" + /^\[(.+)\]$/.exec(s)[1] : s));
  return "/" + segs.join("/");
}

// The segments of a URL as strings or routes see them: ":x" a parameter, "*" the rest. A template's ${} is a parameter.
function segments(url) {
  const u = url.replace(/^https?:\/\/[^/\s]+/, "").replace(/^\$\{[^}]*\}(?=\/)/, "").replace(/[?#].*$/, "").replace(/\$\{[^}]*\}/g, ":_");
  return u.split("/").filter(Boolean).map((s) => (s === "*" || (s.startsWith(":") && !s.startsWith(":_")) ? s : s.includes(":_") ? ":_" : s));
}

// The slug of the Payload collection or global that a REST URL names: /api/pages, /cms/api/pages/${id}, /api/globals/site.
function payloadApi(url) {
  const u = url.replace(/^https?:\/\/[^/\s]+/, "").replace(/\$\{[^}]*\}/g, ":_");
  const m = /\/api\/(?:globals\/)?([A-Za-z][\w-]*)(?=$|[/?#])/.exec(u);
  return m ? m[1] : null;
}

// Routes that a URL string (or a middleware matcher, with its wildcards) can reach: most literal segments first.
function matchRoutes(routes, value, matcher) {
  if (matcher) {
    const text = value.replace(/[?#].*$/, "");
    const re = new RegExp("^" + text.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:[A-Za-z_]\w*/g, "[^/]+") + "$");
    return routes.filter((r) => re.test(r.url));
  }
  const segs = segments(value);
  if (!segs.length) return [];
  const out = [];
  for (const r of routes) {
    const star = r.segs.indexOf("*");
    if (star < 0 ? r.segs.length !== segs.length : segs.length < star) continue;
    let score = 0, ok = true;
    for (let i = 0; i < (star < 0 ? segs.length : star) && ok; i++) {
      const rs = r.segs[i], s = segs[i];
      if (rs === s) score += 2;
      else if (rs.startsWith(":")) score += s.startsWith(":") ? 1.5 : 1;
      else ok = false;
    }
    if (ok) out.push({ r, score: score - (r.core ? 0.1 : 0) - (star >= 0 ? 0.5 : 0) });
  }
  const best = out.reduce((m, x) => Math.max(m, x.score), -1);
  return out.filter((x) => x.score >= best - 0.15).map((x) => x.r);
}

// ---- The index ----

class Index {
  constructor(root, log) {
    this.root = root;
    this.log = log || (() => {});
    this.facts = new Map(); // file -> facts
    this.pkgs = [];
    this.srcDirs = [];
    this.bddDirs = []; // packages with features: their .feature files, wherever they are
    this.bdd = new bdd.Found(root); // the e2e folders and playwright config globs of any project (bdd.js)
    // The packages found before the first build: whether the index may hold names for a file at all.
    try { this.hasPackages = discover(root).length > 0; } catch (e) { this.hasPackages = false; }
    this.composer = fs.existsSync(path.join(root, "composer.json")); // a Symfony/Oro project: its JavaScript call sites are indexed
    this.pkgDirs = new Map(); // package name -> folder
    this.zoneFile = null;
    this.zoneLocs = new Map(); // zone name -> {file, line, character, length}
    this._r = null;
    this._building = null;
    this._pending = new Map();
    this.isReady = false;
    this.stats = {};
    this.gen = 0;
    this.onChange = null;
  }

  isProjectFile(file) { return !!this.ctxFor(file); }

  // Whether the index can hold a name for the file (a request may wait for the index): a project with Medusa, Payload,
  // Puck or test packages, or a place where test files are.
  mayName(file) { return this.hasPackages || this.pkgs.length > 0 || this.bdd.own(file); }

  ctxFor(file, srcDirs, bddDirs, found) {
    const own = found || this.bdd;
    if (FEATURE.test(file)) {
      return (bddDirs || this.bddDirs).some((d) => file.startsWith(d + path.sep)) || own.own(file) ? { file, project: true, core: false, feature: true } : null;
    }
    const dir = (srcDirs || this.srcDirs).find((d) => file.startsWith(d + path.sep));
    if (!dir) {
      if (own.own(file)) return { file, project: true, core: false, steps: true, route: null };
      return this.isSite(file) ? { file, project: true, core: false, sites: true } : null;
    }
    return { file, project: true, core: false, route: routeUrl(path.join(dir, "api"), file) };
  }

  // A JavaScript or TypeScript file of a Symfony/Oro project (composer.json) in a bundle's public folder or assets/.
  isSite(file) {
    if (!this.composer || !SOURCE.test(file) || /\.d\.[cm]?ts$/.test(file)) return false;
    const r = path.relative(this.root, file);
    if (r.startsWith("..") || path.isAbsolute(r) || r.split(path.sep).some((x) => SITE_SKIP.has(x)) || r.startsWith("public" + path.sep)) return false;
    return SITE_PATH.test(r);
  }

  // The files of isSite below the root, found without entering vendor, node_modules, var or the public folder.
  async siteFiles(pace) {
    const out = [];
    const stack = [this.root];
    while (stack.length) {
      const d = stack.pop();
      let ents;
      try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (!SITE_SKIP.has(e.name) && !e.name.startsWith(".") && p !== path.join(this.root, "public")) stack.push(p); }
        else if (e.isFile() && this.isSite(p)) out.push(p);
      }
      await pace();
    }
    return out;
  }

  // Builds the index from nothing: answers when done; callers during a build share it.
  build() {
    if (!this._building) {
      this._building = this._build().then((v) => { this._building = null; return v; }, (e) => { this._building = null; throw e; });
    }
    return this._building;
  }

  // Builds again from nothing; the old index keeps answering until the new one replaces it.
  async rebuildAll() {
    if (this._building) await this._building.catch(() => {});
    return this.build();
  }

  async _build() {
    const t0 = Date.now();
    const pace = pacer();
    const root = this.root;
    const pkgs = discover(root);
    const srcDirs = pkgs.map((p) => p.src);
    const bddDirs = pkgs.filter((p) => p.bdd).map((p) => p.dir);
    const found = await bdd.discover(root, pace);
    const ctxFor = (file) => this.ctxFor(file, srcDirs, bddDirs, found);
    const core = corePackages(root, pkgs);
    const facts = new Map();
    const jobs = []; // {file, ctx, need}
    for (const p of pkgs) {
      for (const f of await walk(p.src, (n) => SOURCE.test(n) && !/\.d\.[cm]?ts$/.test(n))) {
        jobs.push({ file: f, ctx: ctxFor(f) });
        await pace();
      }
    }
    for (const d of bddDirs) {
      for (const f of await walk(d, (n) => FEATURE.test(n))) { jobs.push({ file: f, ctx: ctxFor(f) }); await pace(); }
    }
    // The e2e folders and configured globs (Oro and Symfony layouts), where the files are not in a package above.
    const have = new Set(jobs.map((j) => j.file));
    for (const f of [...found.files].sort()) if (!have.has(f)) jobs.push({ file: f, ctx: ctxFor(f) });
    this.composer = fs.existsSync(path.join(root, "composer.json"));
    if (this.composer) {
      const have2 = new Set(jobs.map((j) => j.file));
      for (const f of await this.siteFiles(pace)) if (!have2.has(f)) jobs.push({ file: f, ctx: this.ctxFor(f, srcDirs, bddDirs, found), need: /generate\(|__\(/ });
    }
    const nProject = jobs.length;
    let zoneFile = null;
    for (const c of core) {
      const dist = path.join(c.dir, "dist");
      const idx = path.join(dist, "index.js");
      if (fs.existsSync(idx)) jobs.push({ file: idx, ctx: { file: idx, project: false, core: true }, need: /\bModule\b/ });
      if (c.name === "admin-shared" && fs.existsSync(idx)) zoneFile = idx;
      if (!CORE_WALK.has(c.name)) continue;
      const apiDir = path.join(dist, "api");
      for (const f of await walk(dist, (n) => /\.js$/.test(n) && !/\.d\.[cm]?ts$/.test(n))) {
        if (f === idx) continue;
        const route = routeUrl(apiDir, f);
        const ctx = { file: f, project: false, core: true, route };
        if (c.name === "medusa") {
          if (route === null && !/[/\\]subscribers[/\\]/.test(f)) continue;
          jobs.push({ file: f, ctx, need: route ? null : /subscribers|config/ });
        } else if (c.name === "core-flows") {
          jobs.push({ file: f, ctx, need: /createWorkflow|createStep|createHook|Events\b/ });
        } else {
          jobs.push({ file: f, ctx, need: /Events\b|Modules\b|ContainerRegistrationKeys|buildEventNames/ });
        }
      }
    }
    await each(jobs, 16, async (job) => {
      const r = await readStat(job.file);
      if (!r || r.text === null) return;
      if (job.need && !job.need.test(r.text)) return;
      try { facts.set(job.file, extract(r.text, job.ctx)); } catch (e) { this.log("cannot read " + job.file + ": " + e.message); }
      await pace();
    });
    this.pkgs = pkgs;
    this.srcDirs = srcDirs;
    this.bddDirs = bddDirs;
    this.bdd = found;
    this.pkgDirs = new Map(pkgs.filter((p) => p.name).map((p) => [p.name, p.dir]));
    this.zoneFile = zoneFile;
    this.zoneLocs = zoneFile ? scanZones(zoneFile) : new Map();
    this.facts = facts;
    this.isReady = true;
    // Edits and saves that arrived during the build are applied to the new facts.
    const pending = this._pending;
    this._pending = new Map();
    for (const [file, what] of pending) this._apply(file, what === DISK ? readText(file) : what.text);
    this._r = null;
    this.gen++;
    this.isReady = true;
    this.stats = { packages: this.pkgs.length, projectFiles: nProject, coreFiles: jobs.length - nProject, ms: Date.now() - t0 };
    const r = this.resolved();
    this.stats.counts = r.counts;
    if (this.onChange) this.onChange();
    return this.stats;
  }

  // A project file changed (text from the editor or disk), or is gone (null).
  update(file, text) {
    if (this._building) { this._pending.set(file, { text }); return; }
    this._apply(file, text);
  }

  _apply(file, text) {
    if (!this.isReady) return;
    const ctx = this.ctxFor(file);
    if (!ctx || !(SOURCE.test(file) || FEATURE.test(file)) || /\.d\.[cm]?ts$/.test(file)) return;
    if (text === null || text === undefined) {
      if (!this.facts.delete(file)) return;
    } else {
      if (text.length > 2 * 1024 * 1024) return;
      try { this.facts.set(file, extract(text, ctx)); } catch (e) { this.log("cannot read " + file + ": " + e.message); return; }
    }
    this._r = null;
    this.gen++;
    if (this.onChange) this.onChange();
  }

  // Reads a saved project file from disk.
  saved(file) {
    if (!file) return;
    if (this._building) { this._pending.set(file, DISK); return; }
    this.update(file, readText(file));
  }

  resolved() {
    if (!this._r) this._r = resolve(this);
    return this._r;
  }
}

// The text of the widget zones section of @medusajs/admin-shared: each zone string with its place.
function scanZones(file) {
  const out = new Map();
  const text = readText(file, 8 * 1024 * 1024);
  if (!text) return out;
  const from = text.indexOf("// src/extensions/widgets/constants.ts");
  if (from < 0) return out;
  const next = text.indexOf("\n// src/", from + 10);
  const end = next < 0 ? Math.min(text.length, from + 30000) : next;
  const lines = text.slice(0, end).split("\n");
  let off = 0;
  for (let i = 0; i < lines.length; i++) {
    if (off >= from) {
      for (const m of lines[i].matchAll(/"([a-z_]+(?:\.[a-z_]+){1,3}\.(?:before|after))"/g)) {
        if (!out.has(m[1])) out.set(m[1], { file, line: i, character: m.index + 1, length: m[1].length });
      }
    }
    off += lines[i].length + 1;
  }
  return out;
}

// ---- Joining the facts of all files ----

function resolve(index) {
  const consts = new Map(); // key -> [{value, file, line, character}]
  const addConst = (key, e) => { (consts.get(key) || consts.set(key, []).get(key)).push(e); };
  for (const f of ordered(index)) {
    for (const c of f.consts) addConst(c.key, { value: c.value, file: f.file, line: c.line, character: c.character, core: f.core });
  }
  // Where an import of file leads: {file} (a file of the index, or null for a barrel) and {dir} to search under.
  const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];
  const targets = new Map();
  const targetOf = (file, local) => {
    const k = file + "\0" + local;
    if (targets.has(k)) return targets.get(k);
    const f = index.facts.get(file);
    const imp = f && f.imports[local];
    let t = null;
    if (imp) {
      // A relative path, or a "#name" of the package's own "imports".
      const base = imp.spec.startsWith(".") ? path.resolve(path.dirname(file), imp.spec)
        : imp.spec.startsWith("#") ? subpathImport(imp.spec, file) : null;
      if (base) {
        const stem = base.replace(/\.[cm]?[jt]sx?$/, "");
        const hit = [base].concat(EXTS.map((e) => stem + e), EXTS.map((e) => path.join(base, "index" + e))).find((c) => index.facts.has(c));
        t = { name: imp.name, file: hit || null, dir: hit && path.basename(hit).startsWith("index.") ? path.dirname(hit) : hit ? null : base };
      } else {
        let best = null;
        for (const [name, dir] of index.pkgDirs) {
          if ((imp.spec === name || imp.spec.startsWith(name + "/")) && (!best || name.length > best[0].length)) best = [name, dir];
        }
        if (best) t = { name: imp.name, file: null, dir: best[1] };
      }
    }
    targets.set(k, t);
    return t;
  };
  const inside = (e, t) => (t.file && e.file === t.file) || (t.dir && e.file.startsWith(t.dir + path.sep));
  // The constant a name stands for in a file: its own, then the one it imports (the same workspace), then any of that name.
  const lookupConst = (key, file) => {
    const list = consts.get(key);
    const own = list && list.find((x) => x.file === file);
    if (own) return own;
    const dot = key.indexOf(".");
    const local = dot < 0 ? key : key.slice(0, dot);
    const t = targetOf(file, local);
    if (t) {
      const rest = dot < 0 ? "" : key.slice(dot + 1);
      const k2 = t.name === "*" ? rest : t.name + (rest ? "." + rest : "");
      const l2 = k2 && consts.get(k2);
      const hit = l2 && (l2.find((x) => t.file && x.file === t.file) || l2.find((x) => inside(x, t)));
      if (hit) return hit;
    }
    return list ? list[0] : null;
  };
  // Event names that the framework builds from entity names.
  for (const f of ordered(index)) {
    for (const b of f.builders) {
      const names = typeof b.names === "string" ? f.arrays[b.names] : b.names;
      if (!names) continue;
      const pre = lookupConst(b.prefix, f.file);
      const prefix = pre ? pre.value : null;
      for (const n of names) {
        for (const a of ACTIONS) {
          const value = (prefix ? prefix + "." : "") + kebab(n) + "." + a;
          addConst(b.obj + "." + snake(n).toUpperCase() + "_" + a.toUpperCase(), { value, file: f.file, line: b.line, character: b.character, core: f.core });
        }
      }
    }
  }
  const val = (e, file) => {
    if (!e) return null;
    if (e.lit !== undefined) return e.lit;
    let c = lookupConst(e.ref, file);
    if (!c && /^(?:exports|[\w$]+_\d+)\./.test(e.ref)) c = lookupConst(e.ref.split(".").pop(), file);
    return c ? c.value : null;
  };
  const loc = (f, x, extra) => Object.assign({ file: f.file, line: x.line, character: x.character, length: x.length || 0, core: !!f.core }, extra || {});

  const events = new Map();
  const ev = (name) => events.get(name) || events.set(name, { name, decls: [], emits: [], subs: [] }).get(name);
  for (const [key, list] of consts) {
    const dot = key.indexOf(".");
    if (dot < 0 || !/Events$/.test(key.slice(0, dot))) continue;
    for (const c of list) ev(c.value).decls.push({ file: c.file, line: c.line, character: c.character, length: key.length - dot - 1, core: c.core, const: key });
  }
  const workflows = new Map(), steps = new Map(), hooks = new Map(), handlers = new Map(), keys = new Map();
  const add = (map, k, v) => { (map.get(k) || map.set(k, []).get(k)).push(v); };
  const keyOf = (name) => keys.get(name) || keys.set(name, { name, modules: [], registers: [], consts: [], uses: [] }).get(name);
  const routes = [], subscribers = [], jobs = [], links = [], urls = [], widgets = new Map(), strs = new Map(), fwUses = new Map();
  const collections = new Map(), components = new Map(), stepDefs = [], featureSteps = [];
  const coll = (slug) => collections.get(slug) || collections.set(slug, { slug, kind: "collection", defs: [], uses: [] }).get(slug);
  const comp = (name) => components.get(name) || components.set(name, { name, defs: [], uses: [] }).get(name);
  const unresolved = { emits: 0 };
  for (const f of ordered(index)) {
    for (const w of f.workflows) {
      const id = val(w.id, f.file);
      if (id) add(workflows, id, loc(f, w, { id, idLine: w.idLine, varName: w.varName, length: 0 }));
    }
    for (const s of f.steps) {
      const id = val(s.id, f.file);
      if (id) add(steps, id, loc(f, s, { id, idLine: s.idLine, varName: s.varName }));
    }
    for (const h of f.hooks) {
      const w = h.owner ? f.workflows.find((x) => x.varName === h.owner) : null;
      add(hooks, h.name, loc(f, h, { name: h.name, owner: h.owner, workflowId: w ? val(w.id, f.file) : null }));
    }
    for (const h of f.handlers) add(handlers, h.name, loc(f, h, { recv: h.recv, name: h.name }));
    for (const e of f.emits) { const n = val(e, f.file); if (n) ev(n).emits.push(loc(f, e)); else unresolved.emits++; }
    const subEvents = [];
    for (const e of f.subs) { const n = val(e, f.file); if (n) { ev(n).subs.push(loc(f, e)); subEvents.push(n); } }
    if (f.subscriber) subscribers.push(loc(f, f.subscriber, { events: subEvents }));
    if (f.job) jobs.push(loc(f, f.job, { name: f.job.name || path.basename(f.file).replace(/\.[^.]+$/, ""), schedule: f.job.schedule }));
    for (const l of f.links) links.push(loc(f, l, { name: l.name }));
    for (const m of f.modules) {
      const name = val(m.name, f.file);
      if (name) keyOf(name).modules.push(loc(f, m, { service: m.service }));
    }
    for (const r of f.registers) keyOf(r.name).registers.push(loc(f, r));
    for (const r of f.resolves) {
      // A bare name must be a constant of this file, an imported one or an UPPER_CASE name: `resolve(name)` is a variable.
      let n;
      if (r.lit === undefined && !r.ref.includes(".") && !/^[A-Z][A-Z0-9_]+$/.test(r.ref)) {
        const c = lookupConst(r.ref, f.file);
        n = c && (c.file === f.file || targetOf(f.file, r.ref)) ? c.value : null;
      } else n = val(r, f.file);
      if (n) keyOf(n).uses.push(loc(f, r));
    }
    for (const z of f.zones) add(widgets, z.lit, loc(f, z));
    for (const u of f.urls) urls.push(loc(f, u, { value: u.value, matcher: u.matcher }));
    for (const s of f.strs) add(strs, s.value, loc(f, s));
    for (const u of f.fwUses) add(fwUses, u.kind + ":" + u.name, loc(f, u));
    for (const d of f.payloadDefs) {
      const slug = val(d.slug, f.file);
      if (!slug) continue;
      const c = coll(slug);
      c.kind = d.kind;
      c.defs.push(loc(f, d, { fields: d.fields, spread: d.spread, kind: d.kind }));
    }
    for (const c of f.components) comp(c.name).defs.push(loc(f, c, { typed: c.typed }));
    for (const d of f.stepDefs) stepDefs.push(loc(f, d, { kw: d.kw, text: d.text, regex: d.regex, flags: d.flags }));
    for (const s of f.featureSteps) featureSteps.push(loc(f, s, { kw: s.kw, text: s.text }));
    if (f.route && f.route.methods.length) {
      const first = f.route.methods[0];
      routes.push({ url: f.route.url, segs: segments(f.route.url), methods: f.route.methods, file: f.file, line: first.line, character: first.character, core: !!f.core });
    }
  }
  for (const key of ["Modules", "ContainerRegistrationKeys"]) {
    for (const [k, list] of consts) {
      if (!k.startsWith(key + ".")) continue;
      for (const c of list) keyOf(c.value).consts.push({ file: c.file, line: c.line, character: c.character, length: k.length - key.length - 1, core: c.core, const: k });
    }
  }
  // Uses of Payload collections and Puck components: needs every definition first.
  for (const f of ordered(index)) {
    for (const u of f.payloadUses) {
      const n = val(u, f.file);
      if (!n) continue;
      if (u.via === "component") { const c = components.get(n); if (c) c.uses.push(loc(f, u)); } else { const c = collections.get(n); if (c) c.uses.push(loc(f, u)); }
    }
    for (const b of f.blocks) { const c = components.get(b.name); if (c) c.uses.push(loc(f, b)); }
    for (const u of f.urls) {
      const n = payloadApi(u.value);
      const c = n && collections.get(n);
      if (c) c.uses.push(loc(f, u));
    }
  }
  const byLine = new Map(); // file:line -> the step definitions written there
  for (const d of stepDefs) { const k = d.file + ":" + d.line; (byLine.get(k) || byLine.set(k, []).get(k)).push(d); }
  const compByLine = new Map(); // file:line -> the names of components defined there
  for (const c of components.values()) for (const d of c.defs) { const k = d.file + ":" + d.line; (compByLine.get(k) || compByLine.set(k, []).get(k)).push(c.name); }
  routes.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  const zones = new Map();
  for (const [name, l] of index.zoneLocs) zones.set(name, { name, decl: l, uses: [] });
  for (const [name, list] of widgets) (zones.get(name) || zones.set(name, { name, decl: null, uses: [] }).get(name)).uses.push(...list);
  const counts = { event: events.size, workflow: workflows.size, step: steps.size, hook: hooks.size, route: routes.length,
    key: keys.size, zone: zones.size, subscriber: subscribers.length, job: jobs.length, link: links.length,
    collection: [...collections.values()].filter((c) => c.defs.length && c.kind === "collection").length,
    global: [...collections.values()].filter((c) => c.defs.length && c.kind === "global").length,
    block: [...components.values()].filter((c) => c.defs.length).length, testStep: stepDefs.length, featureStep: featureSteps.length };
  return { consts, events, workflows, steps, hooks, handlers, keys, routes, zones, subscribers, jobs, links, urls, strs, fwUses, counts, lookupConst,
    collections, components, stepDefs, featureSteps, val, stepDefsByLine: byLine, componentsByLine: compByLine, unresolved };
}

module.exports = { Index, discover, matchRoutes, segments, routeUrl, pnpmGlobs, scanZones, payloadApi };
