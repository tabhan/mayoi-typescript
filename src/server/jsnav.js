// Module names and imported names of JavaScript and TypeScript files, as answers: the file a module name stands
// for and the declaration behind an imported name. The names come from js.js; the files from Oro's rules (when the
// Symfony/Oro pack has js.json: framework.js) first, then Node's.
"use strict";
const path = require("path");
const js = require("./js");
const { readText } = require("./files");

// The file of a module name imported by file: {file, own}, or null. own: the framework's rules named it (the
// proxy then answers without asking the language server); otherwise Node's did (relative paths, node_modules).
function moduleOf(root, fw, name, file) {
  const mine = fw ? fw.moduleFile(name) : null;
  if (mine) return { file: mine, own: true };
  const f = js.resolve(root, name, file);
  return f ? { file: f, own: false } : null;
}

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;

// What a name a module gave means (see js.importAt): the place in the module's file that declares the export, or
// its member, with that line as snippet; null when the module or the member is not found.
function importOf(root, fw, t, file) {
  const m = moduleOf(root, fw, t.module, file);
  if (!m) return null;
  if (!SOURCE.test(m.file)) return t.member ? null : { file: m.file, line: 0, character: 0, length: 0, snippet: "" };
  const text = readText(m.file);
  if (text === null) return null; // missing, or a bundle too large to be a source file
  const e = js.exported(text, t.name, t.member);
  if (t.member && !e.found) return null;
  const snippet = e.found ? (text.split("\n")[e.line] || "").trim().slice(0, 200) : "";
  return { file: m.file, line: e.line, character: e.character, length: e.found ? (t.member || "").length : 0, snippet };
}

const rel = (root, f) => {
  const r = path.relative(root, f);
  return (r.startsWith("..") ? f : r).split(path.sep).join("/");
};

module.exports = { moduleOf, importOf, rel };
