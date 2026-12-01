// Where the playwright-bdd files of a project are, beyond the packages that depend on playwright-bdd or
// @cucumber/cucumber (index.js discover): the e2e folders of Oro and Symfony layouts and the globs of the playwright
// config's defineBddConfig({features, steps}).
//
//   by convention  a feature file (*.feature) or a steps file (*.steps.ts, any script below a Steps folder) below an
//                  `e2e` folder, as in src/Acme/ShopBundle/Tests/E2e/{Features,Steps}, <bundle>/Resources/e2e, e2e/
//                  or tests/e2e
//   by config      the string globs of `features:` and `steps:` in defineBddConfig(...), when they are plain strings
//                  (also as the argument of a helper call, fromRoot('src/**/*.feature'): a glob is tried from the
//                  config's folder and from the project's)
//
// Never below node_modules, vendor, var, public/bundles or a hidden folder (.claude/worktrees holds copies of the
// project). Behat's Tests/Behat features have PHP steps and are left out.
"use strict";
const fs = require("fs");
const path = require("path");
const { lex } = require("./lex");
const { readText } = require("./files");

const posix = (f) => f.split(path.sep).join("/");
const FEATURE = /\.feature$/i;
const SCRIPT = /\.[cm]?[jt]sx?$/i;
const DECL = /\.d\.[cm]?[jt]s$/i;
const E2E = /(?:^|\/)e2e\//i;
const STEPS = /\.steps?\.[cm]?[jt]sx?$|(?:^|\/)steps\//i;
const SKIP = /(?:^|\/)(?:\.[^/]+|node_modules|vendor|var)\//;
const SKIP_DIR = /^(?:\.|node_modules$|vendor$|var$)/;
const CONFIG = /^playwright[\w.-]*\.config\.[cm]?[jt]s$/;
const MAX_WALK = 20000;

const rel = (root, f) => { const r = path.relative(root, f); return r.startsWith("..") || path.isAbsolute(r) ? null : posix(r); };

// A glob (with **, *, ?, {a,b}) as a regular expression over a whole path.
function globRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") { re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += glob[i + 2] === "/" ? 2 : 1; } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") { const j = glob.indexOf("}", i); if (j > 0) { re += "(?:" + glob.slice(i + 1, j).split(",").map((x) => globBody(x)).join("|") + ")"; i = j; } else re += "\\{"; }
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}
const globBody = (x) => x.replace(/[.+^${}()|[\]\\*?]/g, "\\$&");

// The folder a glob starts in: its segments before the first one with a wildcard.
function globBase(glob) {
  const segs = glob.split("/");
  const out = [];
  for (const s of segs) { if (/[*?{[]/.test(s)) break; out.push(s); }
  if (out.length === segs.length) out.pop(); // no wildcard: the last segment is a file
  return out.join("/") || ".";
}

// The string globs of defineBddConfig({features, steps}) in a config's text: {features: [], steps: []}.
function configGlobs(text) {
  const out = { features: [], steps: [] };
  const call = /defineBddConfig\s*\(/.exec(text);
  if (!call) return out;
  const at = call.index;
  const { code, strings } = lex(text);
  const open = code.indexOf("(", at);
  if (open < 0) return out;
  // The argument object: to its closing bracket.
  let depth = 0, end = code.length;
  const byStart = new Map(strings.map((s) => [s.start, s]));
  const inside = [];
  for (let i = open; i < code.length; i++) {
    const s = byStart.get(i);
    if (s) { inside.push(s); i = s.end; continue; }
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { depth--; if (depth <= 0) { end = i; break; } }
  }
  const body = code.slice(open, end);
  for (const key of ["features", "steps"]) {
    const m = new RegExp("(?<![\\w$.])" + key + "\\s*:\\s*").exec(body);
    if (!m) continue;
    const from = open + m.index + m[0].length;
    // The value: a string, or an array of items (strings, helper calls with a string), to the matching bracket.
    let j = from, d = 0, stop = from;
    for (; j < end; j++) {
      const s = byStart.get(j);
      if (s) { j = s.end; continue; }
      const c = code[j];
      if (c === "[" || c === "(" || c === "{") d++;
      else if (c === "]" || c === ")" || c === "}") { d--; if (d < 0) break; }
      else if (c === "," && d === 0) break;
    }
    stop = j;
    for (const s of inside) if (s.start >= from && s.end < stop && !s.value.includes("${") && /[./*]/.test(s.value)) out[key].push(s.value);
  }
  return out;
}

// What discovery found: {own(file): whether a path is a playwright-bdd file, files: [..], configs: [..]}.
class Found {
  constructor(root) { this.root = root; this.files = new Set(); this.patterns = []; this.configs = []; }

  // A feature or steps file by the e2e folder convention or the config's globs (a path test: the file need not exist).
  own(file) {
    const isF = FEATURE.test(file);
    if (!isF && !(SCRIPT.test(file) && !DECL.test(file))) return false;
    const r = rel(this.root, file);
    if (r === null || SKIP.test(r) || r.startsWith("public/bundles/")) return false;
    if (E2E.test(r) && (isF || STEPS.test(r))) return true;
    return this.patterns.some((p) => p.re.test(file) && (isF ? p.feature : p.steps));
  }
}

// Finds the e2e folders and playwright configs below root, then the files of both.
async function discover(root, pace) {
  const found = new Found(root);
  const dirsE2e = [], configs = [];
  const walkFor = async (dir, depth) => {
    let ents;
    try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIR.test(e.name) || /^(?:dist|build|coverage|\.next)$/.test(e.name)) continue;
        if (p === path.join(root, "public")) continue;
        if (/^e2e$/i.test(e.name)) { dirsE2e.push(p); continue; } // its content is walked below
        if (depth < 14) await walkFor(p, depth + 1);
      } else if (e.isFile() && CONFIG.test(e.name)) configs.push(p);
    }
    if (pace) await pace();
  };
  await walkFor(root, 0);
  const add = (f) => { if (found.own(f)) found.files.add(f); };
  const walkAll = async (dir, n) => {
    const stack = [dir];
    while (stack.length && n.count < MAX_WALK) {
      const d = stack.pop();
      let ents;
      try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) stack.push(p); } else if (e.isFile()) { n.count++; add(p); if (CONFIG.test(e.name)) configs.push(p); }
      }
      if (pace) await pace();
    }
  };
  const n = { count: 0 };
  for (const d of dirsE2e) await walkAll(d, n);
  // The configs' globs.
  const seen = new Set();
  for (const c of configs) {
    if (seen.has(c)) continue;
    seen.add(c);
    const text = readText(c);
    if (text === null) continue;
    const g = configGlobs(text);
    if (!g.features.length && !g.steps.length) continue;
    found.configs.push(c);
    for (const [kind, list] of [["feature", g.features], ["steps", g.steps]]) {
      for (const glob of list) {
        const g0 = glob.replace(/^\.\//, "");
        const bases = path.isAbsolute(g0) ? [g0] : [path.resolve(path.dirname(c), g0), path.resolve(root, g0)];
        for (const full of new Set(bases)) {
          const r = rel(root, full);
          if (r === null) continue;
          found.patterns.push({ re: globRegex(posix(full)), feature: kind === "feature", steps: kind === "steps" });
          const base = path.join(root, globBase(r));
          const m = { count: 0 };
          const stack = [base];
          const re = globRegex(posix(full));
          while (stack.length && m.count < MAX_WALK) {
            const d = stack.pop();
            let ents;
            try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
            for (const e of ents) {
              const p = path.join(d, e.name);
              if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) stack.push(p); } else if (e.isFile()) { m.count++; if (re.test(posix(p)) && found.own(p)) found.files.add(p); }
            }
            if (pace) await pace();
          }
        }
      }
    }
  }
  return found;
}

module.exports = { Found, discover, configGlobs, globRegex, globBase };
