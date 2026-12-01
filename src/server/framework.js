// Names of a Symfony or Oro project that JavaScript files use, from files that tabhan-oro (else tabhan-symfony)
// write to their storage folder: routes.json (routing.generate('name')), translations.json (__('key')) and
// js.json (Oro's module names). Nothing of PHP is read here. The pack is on when the project has a composer.json.
//
// The files are stat'ed at most once a second (when asked) and read again only when their mtime or size changed;
// a file that is missing or unreadable is simply no data (the plugins may not have run yet).
//   routes.json        [{name, path, methods, controller, file, line}]               (file relative to the project)
//   translations.json  [[file, locale, domain, [[key, line, value]]]]
//   js.json            {"v":1, "bundles":{short: dir}, "publicDir": dir|null, "aliases":[{name, target, prefix, file, line}],
//                       "jsDomains":[...]}
// `bundles` is keyed by the short name Oro's webpack config uses in "<short>/js/..." names: the bundle class name in
// lower case without "Bundle" (OroUIBundle -> oroui). A line is zero-based.
"use strict";
const fs = require("fs");
const path = require("path");
const { readText } = require("./files");
const js = require("./js");

const CHECK_MS = 1000;
const NAMES = ["tabhan-oro", "tabhan-symfony"]; // the first that has the file wins
const JS_DEFAULT = ["jsmessages", "validators"]; // TranslationBundle's default when js.json says nothing
const JS_EXT = ["", ".js", ".ts", "/index.js"];

const isKey = (s) => s.length <= 300 && s.includes(".") && /^[\w][\w.\-]*$/.test(s) && /[\w]$/.test(s);
// routing.generate('name'), Routing.generate('name'); __('key'), _.__('key')
const ROUTE_CALL = /(?<![\w$.])[Rr]outing\.generate\(\s*$/;
const TRANS_CALL = /(?<![\w$.])(?:_\.)?__\(\s*$/;

class Framework {
  constructor(root, log) {
    this.root = root;
    this.log = log || (() => {});
    this.on = false;
    this.checked = 0;
    this.kept = new Map(); // file name -> {file, mtime, size, data}
  }

  // The folders to read, nearest plugin first. TABHAN_TS_FRAMEWORK_DIR replaces them (for tests and trials).
  dirs() {
    const own = process.env.TABHAN_TS_FRAMEWORK_DIR;
    return own ? [own] : NAMES.map((n) => path.join(this.root, ".mayoi", n));
  }

  // Looks at the files again when the last look is over a second old.
  refresh() {
    const now = Date.now();
    if (now - this.checked < CHECK_MS) return;
    this.checked = now;
    this.on = fs.existsSync(path.join(this.root, "composer.json"));
    if (!this.on) { this.kept.clear(); return; }
    for (const name of ["routes.json", "translations.json", "js.json"]) this.load(name);
  }

  load(name) {
    let st = null, file = null;
    for (const d of this.dirs()) {
      try { st = fs.statSync(path.join(d, name)); file = path.join(d, name); if (st.isFile()) break; st = null; } catch (e) { st = null; }
    }
    const prev = this.kept.get(name);
    if (!st) { if (prev) this.kept.delete(name); return; }
    if (prev && prev.file === file && prev.mtime === st.mtimeMs && prev.size === st.size) return;
    const text = readText(file, 64 * 1024 * 1024);
    let data = null;
    try { data = text === null ? null : JSON.parse(text); } catch (e) { this.log("cannot read " + file + ": " + e.message); }
    // The old data stays when the new text cannot be read (a file being replaced).
    if (data === null && prev) return;
    this.kept.set(name, { file, mtime: st.mtimeMs, size: st.size, data: data === null ? null : this.derive(name, data) });
  }

  // Whether the pack is on (the project has a composer.json).
  active() { this.refresh(); return this.on; }

  abs(f) { return path.isAbsolute(f) ? f : path.join(this.root, f); }

  derive(name, data) {
    if (name === "routes.json") {
      const routes = new Map();
      for (const r of Array.isArray(data) ? data : []) {
        if (!r || typeof r.name !== "string" || typeof r.file !== "string") continue;
        const list = routes.get(r.name) || routes.set(r.name, []).get(r.name);
        list.push({ name: r.name, path: r.path || "", methods: r.methods || [], controller: r.controller || "", file: this.abs(r.file), line: r.line | 0 });
      }
      return routes;
    }
    if (name === "translations.json") {
      const trans = new Map();
      for (const f of Array.isArray(data) ? data : []) {
        if (!Array.isArray(f) || typeof f[0] !== "string" || !Array.isArray(f[3])) continue;
        const file = this.abs(f[0]);
        for (const e of f[3]) {
          if (!Array.isArray(e) || typeof e[0] !== "string" || !e[0]) continue;
          const [key, line, value] = e;
          const list = trans.get(key) || trans.set(key, []).get(key);
          list.push({ file, locale: f[1], domain: f[2], line: line | 0, value: typeof value === "string" ? value : "" });
        }
      }
      return trans;
    }
    if (!data || data.v !== 1) { this.log("js.json: unknown version " + (data && data.v) + ", ignored"); return null; }
    const aliases = new Map();
    for (const a of Array.isArray(data.aliases) ? data.aliases : []) {
      if (!a || typeof a.name !== "string" || typeof a.target !== "string") continue;
      (aliases.get(a.name) || aliases.set(a.name, []).get(a.name)).push({ target: a.target, prefix: !!a.prefix });
    }
    const bundles = new Map();
    for (const [k, v] of Object.entries(data.bundles || {})) bundles.set(k, [].concat(v).filter((x) => typeof x === "string"));
    return { bundles, aliases, publicDir: typeof data.publicDir === "string" ? data.publicDir : null,
      jsDomains: Array.isArray(data.jsDomains) ? data.jsDomains.filter((x) => typeof x === "string") : [] };
  }

  get(name) {
    this.refresh();
    if (!this.on) return null;
    const k = this.kept.get(name);
    return k ? k.data : null;
  }

  // ---- Routes ----
  routes(name) { const m = this.get("routes.json"); return (m && m.get(name)) || []; }

  // ---- Translations: the definitions of a key, those of JavaScript's domains first when there are any ----
  jsDomains() {
    const j = this.get("js.json");
    return j ? j.jsDomains : JS_DEFAULT;
  }

  translations(key) {
    const m = this.get("translations.json");
    const all = (m && m.get(key)) || [];
    const want = this.jsDomains();
    const mine = want.length ? all.filter((d) => want.includes(d.domain)) : all;
    const rank = (d) => (d.locale === "en" ? 0 : 1);
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    return (mine.length ? mine : all).slice().sort((a, b) => rank(a) - rank(b) || cmp(a.locale, b.locale) || cmp(a.domain, b.domain) || cmp(a.file, b.file));
  }

  // ---- Oro's module names (as AssetBundle's webpack config resolves "<name>/js/foo": aliases, a bundle's public
  // folder, then node_modules). null when there is no js.json or the name is a relative one (Node's rules). ----
  alias(j, name) {
    for (const d of j.aliases.get(name) || []) if (d.target !== name) return d.target;
    for (let i = name.lastIndexOf("/"); i > 0; i = name.lastIndexOf("/", i - 1)) {
      for (const d of j.aliases.get(name.slice(0, i)) || []) if (d.prefix) return d.target + name.slice(i);
    }
    return null;
  }

  publicFile(j, short, rest) {
    for (const dir of j.bundles.get(short) || []) {
      const f = js.pick(path.join(dir, "Resources/public", rest), JS_EXT);
      if (f) return f;
    }
    return js.pick(path.join(j.publicDir || path.join(this.root, "public"), "bundles", short, rest), JS_EXT);
  }

  moduleFile(name, depth) {
    const j = this.get("js.json");
    if (!j) return null;
    return this.moduleIn(j, name, depth || 0);
  }

  moduleIn(j, name, depth) {
    name = name.replace(/^[\w-]+!/, "").replace(/\$$/, "");
    if (!name || name.startsWith("/") || name.startsWith(".") || name.includes("..")) return null;
    const a = depth < 5 ? this.alias(j, name) : null;
    const viaAlias = a && this.moduleIn(j, a, depth + 1);
    if (viaAlias) return viaAlias;
    const i = name.indexOf("/");
    if (i > 0 && name[0] !== "@") {
      const f = this.publicFile(j, name.slice(0, i), name.slice(i + 1));
      if (f) return f;
    }
    return i > 0 ? js.pick(path.join(this.root, "node_modules", name), JS_EXT) : null;
  }
}

// The target of a string whose source in front of its quote is `before`, or null:
//   {kind: "route", name}  routing.generate('name');  {kind: "trans", name}  __('key')
function stringTarget(before, value) {
  if (ROUTE_CALL.test(before) && /^[\w.-]+$/.test(value)) return { kind: "route", name: value };
  if (TRANS_CALL.test(before) && isKey(value)) return { kind: "trans", name: value };
  return null;
}

module.exports = { Framework, stringTarget, isKey };
