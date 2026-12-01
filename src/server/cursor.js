// What the cursor is on: a Medusa name in a string or a constant, from the text of the open file.
"use strict";
const { lex } = require("./lex");
const { lineStarts, offsetAt } = require("./text");
const { METHODS, STEP_LINE } = require("./extract");
const { payloadApi } = require("./index");
const js = require("./js");
const { stringTarget } = require("./framework");

const URL_STRING = /^(?:https?:\/\/[^/\s]+|\$\{[^}]*\})?\/[A-Za-z]/;
const lexed = new Map(); // text -> {code, strings}, the last few

function lexOf(text) {
  let l = lexed.get(text);
  if (!l) {
    l = lex(text);
    if (lexed.size >= 4) lexed.delete(lexed.keys().next().value);
    lexed.set(text, l);
  }
  return l;
}

// The string around offset, or null.
function stringAt(strings, off) {
  let lo = 0, hi = strings.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = strings[mid];
    if (off < s.start) hi = mid - 1;
    else if (off > s.end) lo = mid + 1;
    else return s;
  }
  return null;
}

// The step on a line of a Gherkin file: {text, line} or null.
function featureStep(text, starts, line) {
  const a = starts[line];
  const b = line + 1 < starts.length ? starts[line + 1] - 1 : text.length;
  const m = STEP_LINE.exec(text.slice(a, b).replace(/\r$/, ""));
  if (!m) return null;
  const fences = text.slice(0, a).match(/^[ \t]*(?:"""|```)/gm);
  if (fences && fences.length % 2) return null; // inside a doc string
  // Below Feature: or Rule: and before the first scenario the text is prose.
  for (let l = line - 1; l >= 0; l--) {
    const t = text.slice(starts[l], starts[l + 1] - 1);
    if (/^\s*(?:Feature|Ability|Business Need|Rule)\s*:/.test(t)) return null;
    if (/^\s*(?:Background|Scenario|Scenario Outline|Scenario Template|Example|Examples|Scenarios)\s*:/.test(t)) break;
  }
  return { text: m[3], line };
}

// {kind, ...} for the Medusa name under pos, or null.
//   event {name}, hook {name, recv, decl}, id {id}, url {value, matcher}, key {name, constLoc}, zone {name}, routeFile {route},
//   collection {name}, component {name}, step {text} (a feature line), stepDef {def}
function targetAt(text, pos, file, R) {
  const starts = lineStarts(text);
  if (pos.line >= starts.length) return null;
  if (/\.feature$/i.test(file)) {
    const st = featureStep(text, starts, pos.line);
    return st ? { kind: "step", text: st.text, file, line: st.line } : null;
  }
  const off = offsetAt(starts, text, pos);
  const sds = R.stepDefsByLine.get(file + ":" + pos.line);
  if (sds) {
    const d = sds.find((x) => pos.character >= x.character - 1 && pos.character <= x.character + x.length + 1);
    if (d) return { kind: "stepDef", def: d };
  }
  const { code, strings } = lexOf(text);
  const s = stringAt(strings, off);
  if (s && off > s.start) {
    const v = s.value;
    if (!v || v.length > 200 || (s.quote !== "`" && /\s/.test(v))) return null;
    const before = code.slice(Math.max(0, s.start - 120), s.start);
    if (/(?:createHook)\)?\s*(?:<[^()=;]*>)?\s*\(\s*$/.test(before)) return { kind: "hook", name: v, decl: true, file };
    if (/\.\s*(?:resolve|register)\s*(?:<[^()=;]*>)?\s*\(\s*$/.test(before) && !/(?:path|require|Promise)\s*\.\s*resolve\s*\(\s*$/.test(before)) return { kind: "key", name: v };
    if (/\bzone\s*:\s*(?:\[[^\]]*)?$/.test(before) && /^[a-z_]+(?:\.[a-z_]+)+$/.test(v)) return { kind: "zone", name: v };
    if (URL_STRING.test(v) && !s.value.includes("\n")) {
      if (/(?:from|import|require\s*\()\s*\(?\s*$/.test(before)) return null;
      const slug = payloadApi(v);
      const pc = slug && R.collections.get(slug);
      if (pc && pc.defs.length) return { kind: "collection", name: slug };
      return { kind: "url", value: v, matcher: /\bmatcher\s*:\s*$/.test(before) };
    }
    if (/^[A-Za-z][\w-]*$/.test(v)) {
      const pc = R.collections.get(v);
      if (pc && pc.defs.length && /\b(?:collection|relationTo|slug|collections|globals)\s*:\s*(?:\[[^\]]*)?$/.test(before)) return { kind: "collection", name: v };
      const cc = R.components.get(v);
      if (cc && cc.defs.length && (/\btype\s*:\s*$/.test(before) && /\bprops\b/.test(code.slice(Math.max(0, s.start - 300), s.end + 300))
        || /\bcomponents\s*:\s*\[[^\]]*$/.test(before))) return { kind: "component", name: v };
    }
    const eventCtx = /\b(?:eventName|event|name)\s*:\s*(?:\[[^\]]*)?$/.test(before) || /\.\s*(?:emit|subscribe)\s*\(\s*(?:\[\s*)?(?:\{\s*)?$/.test(before);
    if (/^[\w.:-]+$/.test(v)) {
      if (R.events.has(v)) return { kind: "event", name: v };
      if (eventCtx && /\b(?:eventName|event)\s*:|\.\s*(?:emit|subscribe)\s*\(/.test(before)) return { kind: "event", name: v };
      if (R.workflows.has(v) || R.steps.has(v)) return { kind: "id", id: v };
      if (R.zones.has(v)) return { kind: "zone", name: v };
    }
    return null;
  }
  if (s) return null;
  // An identifier.
  const lineStart = starts[pos.line];
  let a = off, b = off;
  while (a > lineStart && /[\w$]/.test(code[a - 1])) a--;
  while (b < code.length && /[\w$]/.test(code[b])) b++;
  const word = code.slice(a, b);
  if (!word || /^\d/.test(word)) return null;
  const left = code.slice(Math.max(lineStart, a - 80), a), right = code.slice(b, b + 80);
  let m = /([A-Za-z_$][\w$]*)\s*\.\s*hooks\s*\.\s*$/.exec(left);
  if (m && /^\s*\(/.test(right)) return { kind: "hook", name: word, recv: m[1], decl: false, file };
  const cn = R.componentsByLine.get(file + ":" + pos.line);
  if (cn && cn.includes(word)) return { kind: "component", name: word };
  const obj = /([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(left);
  const next = /^\s*\.\s*([A-Za-z_$][\w$]*)/.exec(right);
  // resolve(CONST) and resolve(Consts.KEY): a constant that holds a container key
  const inResolve = /\.\s*resolve\s*(?:<[^()=;]*>)?\s*\(\s*(?:[\w$]+\s*\.\s*)*$/.test(left) && !/(?:path|require|Promise|posix|win32)\s*\.\s*resolve\s*\(\s*$/.test(left) && /^\s*[),]/.test(right.replace(/^\s*\.\s*[\w$]+/, ""));
  const keyOf = (o, p) => {
    const key = o + "." + p;
    const c = R.lookupConst(key, file);
    if (!c) return null;
    if (/Events$/.test(o)) return { kind: "event", name: c.value };
    if (o === "Modules" || o === "ContainerRegistrationKeys") return { kind: "key", name: c.value };
    if (inResolve && !c.core) return { kind: "key", name: c.value, constLoc: c };
    return null;
  };
  if (inResolve && !obj && !next && (/^[A-Z][A-Z0-9_]+$/.test(word) || (R.lookupConst(word, file) || {}).file === file)) {
    const c = R.lookupConst(word, file);
    if (c && !c.core) return { kind: "key", name: c.value, constLoc: c };
  }
  if (obj) {
    const t = keyOf(obj[1], word);
    if (t) return t;
  }
  if (next) {
    const t = keyOf(word, next[1]);
    if (t) return t;
  }
  if (METHODS.includes(word)) {
    const r = R.routes.find((x) => x.file === file);
    if (r && r.methods.some((x) => x.method === word && x.line === pos.line)) return { kind: "routeFile", route: r };
  }
  return null;
}

// The target of a string that names something by the code around it, whatever the project: a module name
// (jsModule {name}) and, in a Symfony or Oro project (fwOn), a route of routing.generate('x') (route {name}) and a
// translation key of __('x') (trans {name}). Needs no index. null for anything else.
function stringTargetAt(text, pos, file, fwOn) {
  if (/\.feature$/i.test(file)) return null;
  const starts = lineStarts(text);
  if (pos.line >= starts.length) return null;
  const off = offsetAt(starts, text, pos);
  const { code, strings } = lexOf(text);
  const s = stringAt(strings, off);
  if (!s || off <= s.start) return null;
  const v = s.value;
  if (!v || v.length > 200 || /\s/.test(v) || v.includes("${")) return null;
  const before = code.slice(Math.max(0, s.start - 6000), s.start);
  if (js.isModuleName(before)) return { kind: "jsModule", name: v };
  return fwOn ? stringTarget(before.slice(-60), v) : null;
}

// The identifier under the cursor when an import gave it (or a member of one): {kind: "jsImport", ...}, or null.
function importTargetAt(text, pos, file) {
  if (/\.feature$/i.test(file)) return null;
  const starts = lineStarts(text);
  if (pos.line >= starts.length) return null;
  const off = offsetAt(starts, text, pos);
  if (stringAt(lexOf(text).strings, off)) return null; // a string is no identifier
  return js.importAt(text, pos);
}

module.exports = { targetAt, lexOf, stringTargetAt, importTargetAt, stringAt };
