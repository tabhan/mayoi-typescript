// JavaScript module names: the strings that name a module (import / export ... from, import(), require(),
// the dependency list of an AMD define or require), the names an import gave, and the file a name stands
// for by Node's rules. Ported from tabhan-symfony; the string under the cursor comes from lex.js here.
"use strict";
const fs = require("fs");
const path = require("path");
const { lineStarts, positionAt } = require("./text");
const { readText, MAX_LINE, MAX_SIZE } = require("./files");

const STR = "(?:'[^'\\n]*'|\"[^\"\\n]*\")";
// Blanks and comments; each comment matches in one way only, so that a failed match stays cheap.
const SKIP = "(?:\\s|//[^\\n]*(?=\\n|$)|/\\*(?:[^*]|\\*(?!/))*\\*/)*";
const ITEMS = "(?:" + STR + SKIP + "," + SKIP + ")";
// from 'x', import 'x', import('x'), require('x')
const DIRECT = /(?<![.\w$])(?:from|import|(?:import|require)\s*\()\s*$/;
// define(['a', 'x'], ...), define('name', ['x'], ...), require(['x'], ...)
const LIST = new RegExp("(?<![.\\w$])(?:define|require|requirejs)\\s*\\(" + SKIP + ITEMS + "?\\[" + SKIP + ITEMS + "*$");

// Whether a string whose source in front of its quote is `before` names a module: import / export ... from,
// import 'x', import('x'), require('x'), or an item of the dependency list of define / require.
const isModuleName = (before) => DIRECT.test(before) || LIST.test(before);

// ---- Names a module gave: import bindings and what hangs on them ----

const ID = "[A-Za-z_$][\\w$]*";
// Each of these ends where its statement cannot go on (a quote or semicolon, a bracket), so
// that a file of statements that never close costs one pass, not one pass per statement.
// IMPORT matches an import without "from" too (groups 2 and 3 empty): the search goes on after it.
const IMPORT = new RegExp("(?<![.\\w$])import\\s+([^'\";]*?)(?:from\\s*(['\"])([^'\"\\n]+)\\2|(?=['\";])|$)", "g");
const REQUIRE = new RegExp("(?<![.\\w$])(?:const|let|var)\\s+(" + ID + "|\\{[^{}]{0,2000}\\})\\s*=\\s*require\\(\\s*(['\"])([^'\"\\n]+)\\2\\s*\\)", "g");
const AMD = new RegExp("(?<![.\\w$])define\\s*\\(\\s*(?:" + STR + "\\s*,\\s*)?\\[([^\\][]{0,20000})\\]\\s*,\\s*function\\s*\\(([^()]{0,5000})\\)", "g");

// The bindings of a file's imports: local name -> {module, name ("default", "*" or the
// exported name), line, endLine (of the statement)}.
function parseImports(text) {
  const out = new Map();
  if (text.length > MAX_SIZE) return out; // a bundle, not a source file
  let starts = null;
  const lineOf = (off) => positionAt(starts || (starts = lineStarts(text)), off).line;
  const add = (local, module, name, m) => {
    if (local && !out.has(local)) out.set(local, { module, name, line: lineOf(m.index), endLine: lineOf(m.index + m[0].length) });
  };
  // "a as b, c" (import) or "a: b, c" (require): [exported, local] pairs.
  const named = (body, m, module) => {
    for (const part of body.split(",")) {
      const x = new RegExp("^\\s*(?:type\\s+)?(" + ID + ")(?:\\s*(?:\\bas\\b|:)\\s*(" + ID + "))?\\s*$").exec(part);
      if (x) add(x[2] || x[1], module, x[1], m);
    }
  };
  let m;
  IMPORT.lastIndex = 0;
  while ((m = IMPORT.exec(text))) {
    if (!m[3]) continue;
    let c = m[1].replace(/^type\s+(?=[\w${*])/, "");
    const braces = /\{([^}]*)\}/.exec(c);
    if (braces) { named(braces[1], m, m[3]); c = c.replace(braces[0], ""); }
    const star = new RegExp("\\*\\s*as\\s+(" + ID + ")").exec(c);
    if (star) { add(star[1], m[3], "*", m); c = c.replace(star[0], ""); }
    const def = new RegExp("^\\s*(" + ID + ")\\s*,?\\s*$").exec(c);
    if (def) add(def[1], m[3], "default", m);
  }
  REQUIRE.lastIndex = 0;
  while ((m = REQUIRE.exec(text))) {
    if (m[1][0] === "{") named(m[1].slice(1, -1), m, m[3]); else add(m[1], m[3], "default", m);
  }
  AMD.lastIndex = 0;
  while ((m = AMD.exec(text))) {
    const mods = [...m[1].matchAll(/(['"])([^'"\n]+)\1/g)].map((x) => x[2]);
    m[2].split(",").map((x) => x.trim()).forEach((local, i) => { if (mods[i] && new RegExp("^" + ID + "$").test(local)) add(local, mods[i], "default", m); });
  }
  return out;
}

// The last file's bindings are kept: every request on a file asks for them.
let lastText = null, lastImports = null;
function imports(text) {
  if (text !== lastText) { lastImports = parseImports(text); lastText = text; }
  return lastImports;
}

// The identifier under the cursor when a module gave it: an import binding, or a member
// of one (binding.member). {kind: "jsImport", module, name, member?, line, endLine}, or null.
function importAt(text, pos) {
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  let a = pos.character, b = pos.character;
  while (a > 0 && /[\w$]/.test(line[a - 1])) a--;
  while (b < line.length && /[\w$]/.test(line[b])) b++;
  const word = line.slice(a, b);
  if (!word || /^\d/.test(word) || !/\b(import|require|define)\b/.test(text)) return null;
  const recv = new RegExp("(?<![.\\w$])(" + ID + ")\\s*\\.\\s*$").exec(line.slice(0, a));
  if (/\.\s*$/.test(line.slice(0, a)) && !recv) return null; // a member of something else
  const imp = imports(text).get(recv ? recv[1] : word);
  if (!imp) return null;
  return Object.assign({ kind: "jsImport" }, imp, recv ? { member: word } : {});
}

const escapeRe = (s) => s.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&");

// Where name is declared in a module's text (const, let, var, function, class): its line, or -1.
function declarationOf(lines, name) {
  const re = new RegExp("^\\s*(?:export\\s+)?(?:default\\s+)?(?:(?:const|let|var)\\s+(?:[^=;]*,\\s*)?|(?:async\\s+)?function\\s*(?:\\*\\s*)?|class\\s+)" + escapeRe(name) + "(?![\\w$])");
  return lines.findIndex((l) => re.test(l));
}

// The line of a module's text that an import of name ("default", "*" or an exported
// name) means, with member the line that defines that member of it: {line, character}.
// A default export of an identifier is followed to the identifier's declaration.
function exported(text, name, member) {
  // A longer line is minified code: no declaration is looked for in it.
  const lines = text.split("\n").map((l) => (l.length > MAX_LINE ? "" : l));
  const at = (i, word) => ({ line: Math.max(i, 0), character: i >= 0 && word ? Math.max(lines[i].indexOf(word), 0) : 0, found: i >= 0 });
  let decl = -1, ident = null;
  if (name === "default") {
    // export default X; module.exports = X; else an AMD factory's last "return X;"
    for (const how of ["export\\s+default|module\\.exports\\s*=", "return"]) {
      for (let i = lines.length - 1; i >= 0 && decl < 0; i--) {
        const m = new RegExp("^\\s*(?:" + how + ")\\s+(" + ID + ")\\s*(?:;\\s*)?$").exec(lines[i]);
        if (m && !/^(function|class|new|true|false|null|undefined|this)$/.test(m[1])) { const d = declarationOf(lines, m[1]); if (d >= 0) { decl = d; ident = m[1]; } }
      }
      if (decl >= 0 || lines.some((l) => /^\s*(export\s+default\b|module\.exports\s*=)/.test(l))) break;
    }
    if (decl < 0) decl = lines.findIndex((l) => /^\s*(export\s+default\b|module\.exports\s*=)/.test(l));
  } else if (name !== "*") {
    ident = name;
    const re = new RegExp("^\\s*export\\s+(?:async\\s+)?(?:const|let|var|function\\s*\\*?|class)\\s+" + escapeRe(name) + "(?![\\w$])|^\\s*(?:module\\.)?exports\\." + escapeRe(name) + "\\s*=");
    decl = lines.findIndex((l) => re.test(l));
    if (decl < 0) {
      // export {local as name}
      const m = new RegExp("export\\s*\\{[^{}]{0,5000}?(?:(?<![\\w$])(" + ID + ")\\s+as\\s+)?(?<![\\w$])" + escapeRe(name) + "\\s*[,}]").exec(text);
      if (m) { ident = m[1] || name; decl = declarationOf(lines, ident); }
    }
  }
  if (!member) return at(decl, ident);
  // The member: a property or method of the exported object or class (also of X.extend({...})),
  // X.member = or X.prototype.member =. The outermost one after the declaration wins.
  const mem = escapeRe(member);
  const prop = new RegExp("^(\\s*)(?:(?:static|async|get|set)\\s+)*(?:\\*\\s*)?(?:" + mem + "\\s*(?::|\\([^)]*\\)\\s*\\{|=\\s*(?:async\\s*)?(?:function|\\())|['\"]" + mem + "['\"]\\s*:)");
  const assign = new RegExp("^(\\s*)" + ID + "(?:\\.prototype)?\\." + mem + "\\s*=");
  let best = -1, indent = Infinity;
  for (let pass = 0; pass < 2 && best < 0; pass++) {
    for (let i = pass === 0 && decl >= 0 ? decl : 0; i < lines.length; i++) {
      const m = prop.exec(lines[i]) || assign.exec(lines[i]);
      if (m && m[1].length < indent) { best = i; indent = m[1].length; }
    }
  }
  return at(best, member);
}

const FILE = ["", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".json"];
const INDEX = ["/index.js", "/index.mjs", "/index.ts"];
function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }
function pick(base, exts) { for (const e of exts) if (isFile(base + e)) return base + e; return null; }
// As Node does: the file, then the folder's package entry, then its index.
// TypeScript's ESM style writes the compiled name ('./x.js' for x.ts): that is tried last.
function load(base) {
  const f = pick(base, FILE) || entry(base) || pick(base, INDEX);
  if (f) return f;
  const m = /^(.*)\.([cm]?)jsx?$/.exec(base);
  return m ? pick(m[1], ["." + m[2] + "ts", ".tsx"]) : null;
}

// The entry of a package folder: its package.json's main or module.
function entry(dir) {
  try {
    const j = JSON.parse(readText(path.join(dir, "package.json")));
    for (const k of ["main", "module"]) {
      const f = typeof j[k] === "string" ? pick(path.join(dir, j[k]), FILE.concat(INDEX)) : null;
      if (f) return f;
    }
  } catch (e) { /* no package.json */ }
  return null;
}

// The path a "#name" stands for by the "imports" of the nearest package.json above the file from, or null
// (whether it exists is not checked). An exact key wins, else the "*" key with the longest prefix; of a
// conditions object or a list, the first "./" target.
function subpathImport(name, from) {
  for (let d = path.dirname(from); ; d = path.dirname(d)) {
    const text = readText(path.join(d, "package.json"));
    if (text !== null) {
      let map;
      try { map = JSON.parse(text).imports || {}; } catch (e) { return null; }
      let key = Object.prototype.hasOwnProperty.call(map, name) ? name : null, star = "";
      if (key === null) {
        for (const k of Object.keys(map)) {
          const [pre, post, more] = k.split("*");
          if (post === undefined || more !== undefined || (key !== null && k.indexOf("*") <= key.indexOf("*"))) continue;
          if (name.length >= k.length && name.startsWith(pre) && name.endsWith(post)) { key = k; star = name.slice(pre.length, name.length - post.length); }
        }
      }
      const target = key === null ? null : local(map[key]);
      return target && path.join(d, target.split("*").join(star));
    }
    if (path.dirname(d) === d) return null;
  }
}
function local(value) {
  if (typeof value === "string") return value.startsWith("./") ? value : null;
  for (const v of Object.values(value || {})) { const t = local(v); if (t) return t; }
  return null;
}

// The file of a module name imported by the file from, or null: a relative
// path, a "#name" of the package's "imports", else node_modules from the file's folder up to the project root.
// Loader prefixes (text!x) and queries (x?raw) are dropped.
function resolve(root, name, from) {
  name = name.replace(/^(?:[\w-]+!)+/, "").replace(/(?!^)[?#].*$/, "");
  if (!name || !from || name.startsWith("/")) return null;
  if (/^\.\.?(\/|$)/.test(name)) {
    return load(path.resolve(path.dirname(from), name));
  }
  if (name.startsWith("#")) {
    const target = subpathImport(name, from);
    return target && load(target);
  }
  for (let d = path.dirname(from); ; d = path.dirname(d)) {
    const f = load(path.join(d, "node_modules", name));
    if (f) return f;
    if (d === root || path.dirname(d) === d) return null;
  }
}

module.exports = { isModuleName, resolve, subpathImport, imports, importAt, exported, load, isFile, pick };
