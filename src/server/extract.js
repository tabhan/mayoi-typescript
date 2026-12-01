// What one file says about Medusa: facts with raw expressions ({lit} or {ref}); the index joins them
// across files (names that are constants resolve there). Reads text only, never runs it.
"use strict";
const { lex, bare, matchClose, container, directProps } = require("./lex");
const { lineStarts, positionAt } = require("./text");
const { stringTarget } = require("./framework");

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const ID = "[A-Za-z_$][\\w$]*";
// A call of a function by name, as written (name() or compiled: (0, mod_1.name)()), with simple generics.
const call = (name) => new RegExp("(?<![\\w$.])(?:[\\w$]+\\.)?" + name + "\\)?\\s*(?:<[^()=;]*>)?\\s*\\(", "g");
const ID_STRING = /^[A-Za-z_][\w.:-]{1,100}$/;
const URL_STRING = /^(?:https?:\/\/[^/\s]+|\$\{[^}]*\})?\/[A-Za-z]/;

// The name before the assignment that a call starts: "const x = call(" or "exports.x = (0, call)(".
const OWNER = new RegExp("(?:(?:const|let|var)\\s+(" + ID + ")(?:\\s*:[^=]*)?|exports\\.(" + ID + "))\\s*=\\s*(?:\\(\\s*0\\s*,\\s*)?$");

// A fact object with nothing in it.
function blank(ctx) {
  return {
    file: ctx.file, core: !!ctx.core, consts: [], arrays: {}, builders: [], workflows: [], steps: [], hooks: [], handlers: [], emits: [], subs: [],
    subscriber: null, job: null, links: [], fwUses: [], modules: [], registers: [], resolves: [], zones: [], matchers: [], urls: [], strs: [], route: null,
    imports: {}, widget: false, payloadDefs: [], payloadUses: [], components: [], blocks: [], stepDefs: [], featureSteps: [],
  };
}

const STEP_LINE = /^(\s*)(Given|When|Then|And|But|\*)\s+(\S.*?)\s*$/;

// The step lines of a Gherkin file: {kw, text, line, character, length}. Doc strings and comments are left out.
function extractFeature(text, ctx) {
  const f = blank(ctx);
  let doc = null, intro = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*("""|```)/.exec(line);
    if (fence) { doc = doc === null ? fence[1] : doc === fence[1] ? null : doc; continue; }
    if (doc !== null || line.length > 1000) continue;
    // The text below Feature: and Rule: is prose ("When I duplicate a product, ...") until the first scenario.
    if (/^\s*(?:Feature|Ability|Business Need|Rule)\s*:/.test(line)) { intro = true; continue; }
    if (/^\s*(?:Background|Scenario|Scenario Outline|Scenario Template|Example|Examples|Scenarios)\s*:/.test(line)) intro = false;
    if (intro) continue;
    const m = STEP_LINE.exec(line);
    if (m) {
      const rest = line.slice(m[1].length + m[2].length);
      f.featureSteps.push({ kw: m[2], text: m[3], line: i, character: m[1].length + m[2].length + rest.length - rest.trimStart().length, length: m[3].length });
    }
  }
  return f;
}

// The routing.generate('name') and __('key') strings of a Symfony/Oro JavaScript file: {kind, name, line, character, length}.
// Gated by a cheap text test; only these facts are kept (the file is not a Medusa source).
function extractSites(text, ctx) {
  const f = blank(ctx);
  if (!text.includes("generate(") && !text.includes("__(")) return f;
  const { code, strings } = lex(text);
  const starts = lineStarts(text);
  for (const s of strings) {
    if (!s.value || s.value.length > 200 || s.value.includes("${")) continue;
    const t = stringTarget(code.slice(Math.max(0, s.start - 60), s.start), s.value);
    if (!t) continue;
    const p = positionAt(starts, s.start + 1);
    f.fwUses.push({ kind: t.kind, name: t.name, line: p.line, character: p.character, length: s.value.length });
  }
  return f;
}

function extract(text, ctx) {
  if (ctx.feature) return extractFeature(text, ctx);
  if (ctx.sites) return extractSites(text, ctx);
  const { code, strings } = lex(text);
  const starts = lineStarts(text);
  const at = (off) => positionAt(starts, off);
  const byStart = new Map(strings.map((s) => [s.start, s]));
  let bareText = null;
  const bareOf = () => bareText || (bareText = bare(code, strings));
  const f = blank(ctx);

  // The expression at offset i: {lit, line, character, length}, {ref: "A.B" or "NAME", ...}, or null; end is the offset after it.
  function expr(i) {
    while (i < code.length && /\s/.test(code[i])) i++;
    const s = byStart.get(i);
    const p = at(i);
    if (s) {
      if (s.quote === "`" && s.value.includes("${")) return null;
      return { lit: s.value, line: p.line, character: p.character + 1, length: s.value.length, end: s.end + 1 };
    }
    const m = /[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*/y;
    m.lastIndex = i;
    const r = m.exec(code);
    if (!r) return null;
    const parts = r[0].split(".").map((x) => x.trim());
    const ref = parts.length > 1 ? parts.slice(-2).join(".") : parts[0];
    return { ref, line: p.line, character: p.character, length: r[0].length, end: i + r[0].length };
  }
  const strip = (e) => (e ? { lit: e.lit, ref: e.ref, line: e.line, character: e.character, length: e.length } : null);

  // ---- constants: NAME = "x", NAME = { KEY: "x" }, enums, the event builder ----
  if (/\b(?:const|let|var|exports)\b/.test(code)) {
    const decl = new RegExp("(?:(?:export\\s+)?(?:const|let|var)\\s+(" + ID + ")(?:\\s*:\\s*[^=\\n;]+?)?|(?<![\\w$.])exports\\.(" + ID + "))\\s*=\\s*(?!=)", "g");
    let m;
    while ((m = decl.exec(code))) {
      const name = m[1] || m[2];
      const j = m.index + m[0].length;
      const p = at(m.index);
      const c = code[j];
      if (c === '"' || c === "'" || c === "`") {
        const s = byStart.get(j);
        if (s && !(s.quote === "`" && s.value.includes("${"))) f.consts.push({ key: name, value: s.value, line: p.line, character: p.character });
      } else if (c === "{") {
        const close = matchClose(bareOf(), j);
        const end = close < 0 ? Math.min(code.length, j + 20000) : close;
        const body = code.slice(j + 1, end);
        const bb = bareOf().slice(j + 1, end);
        const prop = /(?:^|[,{\n])\s*(?:(?:\[\s*[\w$.]+\s*\])|([A-Za-z_$][\w$]*)|(["'])([^"'\n]+)\2)\s*:\s*(["'])([^"'\n]*)\4/g;
        let q, depth = 0, scanned = 0;
        while ((q = prop.exec(body))) {
          for (let k = scanned; k < q.index + q[0].length - 1 && k < bb.length; k++) {
            const ch = bb[k];
            if (ch === "{" || ch === "[" || ch === "(") depth++;
            else if (ch === "}" || ch === "]" || ch === ")") depth--;
          }
          scanned = q.index + q[0].length - 1;
          if (depth !== 0 && q.index > 0) continue;
          const key = q[1] || q[3];
          if (!key) continue;
          const pp = at(j + 1 + q.index + q[0].indexOf(key));
          f.consts.push({ key: name + "." + key, value: q[5], line: pp.line, character: pp.character });
        }
        builder(name, body, p);
      } else if (c === "[") {
        const close = matchClose(bareOf(), j);
        if (close > 0 && close - j < 20000) {
          const items = [];
          let ok = true;
          for (const s of strings) {
            if (s.start > j && s.end < close) items.push(s.value);
          }
          const inner = bareOf().slice(j + 1, close).replace(/["'`\s,]/g, "");
          if (inner) ok = false;
          if (ok && items.length) f.arrays[name] = items;
        }
      } else {
        builder(name, code.slice(j, j + 500).split(/;|\n\s*(?:export|const|let|var|exports\.|function|class)\b/)[0], p);
      }
    }
    // Enums, compiled and source.
    if (code.includes("enum ")) {
      const en = new RegExp("\\benum\\s+(" + ID + ")\\s*\\{", "g");
      let e;
      while ((e = en.exec(code))) {
        const j = e.index + e[0].length - 1;
        const close = matchClose(bareOf(), j);
        const body = code.slice(j + 1, close < 0 ? j + 5000 : close);
        for (const x of body.matchAll(new RegExp("(" + ID + ")\\s*=\\s*([\"'])([^\"'\\n]*)\\2", "g"))) {
          const pp = at(j + 1 + x.index);
          f.consts.push({ key: e[1] + "." + x[1], value: x[3], line: pp.line, character: pp.character });
        }
      }
    }
    if (code.includes('["')) {
      for (const x of code.matchAll(new RegExp("(" + ID + ")\\[\"(" + ID + ")\"\\]\\s*=\\s*\"([^\"\\n]*)\"", "g"))) {
        const pp = at(x.index);
        f.consts.push({ key: x[1] + "." + x[2], value: x[3], line: pp.line, character: pp.character });
      }
    }
  }
  // buildEventNamesFromEntityName(names, prefix): the event names of an object, as the framework builds them.
  function builder(obj, textFrom, p) {
    if (!textFrom.includes("buildEventNamesFromEntityName")) return;
    const m = /buildEventNamesFromEntityName\)?\s*\(\s*([\w$]+|\[[^\]]*\])\s*,\s*([\w$.\s]+?)\s*[),]/.exec(textFrom);
    if (!m) return;
    const names = m[1].startsWith("[") ? [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]) : m[1];
    const parts = m[2].split(".").map((x) => x.trim());
    f.builders.push({ obj, names, prefix: parts.length > 1 ? parts.slice(-2).join(".") : parts[0], line: p.line, character: p.character });
  }

  // ---- workflows, steps, hooks ----
  const hasWf = code.includes("createWorkflow"), hasSt = code.includes("createStep");
  const owner = (start) => {
    const m = OWNER.exec(code.slice(Math.max(0, start - 240), start));
    return m ? m[1] || m[2] : null;
  };
  const named = (re, into) => {
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(code))) {
      const open = m.index + m[0].length - 1;
      let e = expr(open + 1);
      let close = -1;
      if (/^\s*\{/.test(code.slice(open + 1, open + 40))) {
        // call({ name: "x", ... }, fn): the name is a property.
        close = matchClose(bareOf(), open);
        const body = code.slice(open + 1, close < 0 ? open + 800 : Math.min(close, open + 800));
        const nm = /\bname\s*:\s*/.exec(body);
        e = nm ? expr(open + 1 + nm.index + nm[0].length) : null;
      }
      if (!e) continue;
      if (close < 0) close = matchClose(bareOf(), open);
      const p = at(m.index);
      into.push({ id: strip(e), idLine: e.line, varName: owner(m.index), line: p.line, character: p.character, start: m.index, end: close < 0 ? m.index : close });
    }
  };
  if (hasWf) named(call("createWorkflow"), f.workflows);
  if (hasSt) named(call("createStep"), f.steps);
  if (code.includes("createHook")) {
    const re = call("createHook");
    let m;
    while ((m = re.exec(code))) {
      const e = expr(m.index + m[0].length);
      if (!e || e.lit === undefined) continue;
      f.hooks.push({ name: e.lit, line: e.line, character: e.character, length: e.length, start: m.index });
    }
  }
  if (code.includes(".hooks")) {
    const re = new RegExp("(" + ID + ")\\s*\\.\\s*hooks\\s*\\.\\s*(" + ID + ")\\s*\\(", "g");
    let m;
    while ((m = re.exec(code))) {
      const idx = code.indexOf(m[2], m.index + m[0].indexOf("hooks") + 5);
      const p = at(idx);
      f.handlers.push({ recv: m[1], name: m[2], line: p.line, character: p.character, length: m[2].length });
    }
  }
  // Workflows own the hooks created inside their definition.
  for (const h of f.hooks) {
    const w = f.workflows.filter((x) => x.start <= h.start && h.start <= x.end).sort((a, b) => b.start - a.start)[0];
    h.owner = w ? w.varName : null;
  }

  // ---- events ----
  const emitArg = (open, kind) => {
    const close = matchClose(bareOf(), open);
    const end = close < 0 ? Math.min(code.length, open + 1500) : close;
    const slice = code.slice(open + 1, end);
    const out = [];
    let found = false;
    for (const m of slice.matchAll(/\b(?:eventName|name)\s*:\s*/g)) {
      const e = expr(open + 1 + m.index + m[0].length);
      if (e) { out.push(strip(e)); found = true; }
    }
    if (!found && kind === "direct") {
      const e = expr(open + 1);
      if (e) out.push(strip(e));
    }
    return out;
  };
  if (code.includes("emitEventStep")) {
    const re = call("emitEventStep");
    let m;
    while ((m = re.exec(code))) for (const e of emitArg(m.index + m[0].length - 1, "object")) f.emits.push(e);
  }
  if (code.includes(".emit") || code.includes(".subscribe")) {
    const re = /\.\s*(emit|subscribe)\s*(?:<[^()=;]*>)?\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const before = code.slice(Math.max(0, m.index - 80), m.index);
      if (!/(?:event|bus)[\w$]*[)!?]*\s*$/i.test(before) && !/EVENT_BUS[^)]*\)\s*$/.test(before)) continue;
      const list = emitArg(m.index + m[0].length - 1, "direct");
      for (const e of list) (m[1] === "emit" ? f.emits : f.subs).push(e);
    }
  }
  if (/[/\\]subscribers[/\\]/.test(ctx.file) || ctx.kind === "subscriber") {
    const cfg = /(?:(?:export\s+)?const\s+config\b[^=;]*|(?<![\w$.])exports\.config)\s*=\s*\{/.exec(code);
    if (cfg) {
      const open = cfg.index + cfg[0].length - 1;
      const close = matchClose(bareOf(), open);
      const body = code.slice(open + 1, close < 0 ? open + 2000 : close);
      const ev = /\bevent\s*:\s*/.exec(body);
      const list = [];
      if (ev) {
        const from = open + 1 + ev.index + ev[0].length;
        if (code[from] === "[") {
          const cl = matchClose(bareOf(), from);
          let k = from + 1;
          while (k < (cl < 0 ? from + 2000 : cl)) {
            const e = expr(k);
            if (!e) { k++; continue; }
            // An item of the list: a string or a name that stands alone between commas, not a part of a call or a spread.
            let q = k - 1;
            while (q > from && /\s/.test(code[q])) q--;
            if (/^\s*(?:,|\]|$)/.test(code.slice(e.end, e.end + 20)) && (q <= from || code[q] === ",")) list.push(strip(e));
            k = e.end;
            while (k < code.length && /[\s,]/.test(code[k])) k++;
          }
        } else {
          const e = expr(from);
          if (e) list.push(strip(e));
        }
      }
      const p = at(cfg.index);
      f.subscriber = { events: list, line: p.line, character: p.character };
      for (const e of list) f.subs.push(e);
    }
  }
  if (/[/\\]jobs[/\\]/.test(ctx.file)) {
    const cfg = /(?:(?:export\s+)?const\s+config\b[^=;]*|(?<![\w$.])exports\.config)\s*=\s*\{/.exec(code);
    if (cfg) {
      const open = cfg.index + cfg[0].length - 1;
      const close = matchClose(bareOf(), open);
      const body = code.slice(open + 1, close < 0 ? open + 800 : close);
      const nm = /\bname\s*:\s*/.exec(body);
      const sch = /\bschedule\s*:\s*(["'`])([^"'`\n]*)\1/.exec(body);
      const e = nm ? expr(open + 1 + nm.index + nm[0].length) : null;
      const p = at(cfg.index);
      f.job = { name: e && e.lit !== undefined ? e.lit : null, schedule: sch ? sch[2] : "", line: p.line, character: p.character };
    }
  }

  // ---- links, modules, container keys ----
  if (code.includes("defineLink")) {
    const re = call("defineLink");
    let m;
    while ((m = re.exec(code))) {
      const open = m.index + m[0].length - 1;
      const close = matchClose(bareOf(), open);
      const body = code.slice(open + 1, close < 0 ? open + 800 : Math.min(close, open + 800));
      const parts = [...body.matchAll(/linkable\s*\.\s*([\w$]+)/g)].map((x) => x[1]);
      if (parts.length < 2) continue;
      const p = at(m.index);
      f.links.push({ name: parts.slice(0, 2).join(" - "), line: p.line, character: p.character });
    }
  }
  if (/\bModule\b/.test(code)) {
    const re = call("Module");
    let m;
    while ((m = re.exec(code))) {
      const open = m.index + m[0].length - 1;
      const e = expr(open + 1);
      if (!e) continue;
      const close = matchClose(bareOf(), open);
      const body = code.slice(open + 1, close < 0 ? open + 600 : Math.min(close, open + 600));
      const svc = /\bservice\s*:\s*([\w$.]+)/.exec(body);
      const p = at(m.index);
      f.modules.push({ name: strip(e), service: svc ? svc[1].split(".").pop() : "", line: p.line, character: p.character });
    }
  }
  if (ctx.project && code.includes(".register")) {
    for (const m of code.matchAll(/\.\s*register\s*\(\s*(["'])([A-Za-z_][\w:.-]*)\1/g)) {
      const p = at(m.index + m[0].indexOf(m[2]));
      f.registers.push({ name: m[2], line: p.line, character: p.character, length: m[2].length });
    }
  }
  if (ctx.project && code.includes("resolve")) {
    const re = /\.\s*resolve\s*(?:<[^()=;]*>)?\s*\(\s*/g;
    let m;
    while ((m = re.exec(code))) {
      const before = code.slice(Math.max(0, m.index - 30), m.index);
      if (/(?:path|require|Promise|posix|win32|URL|import\.meta)\s*$/.test(before)) continue;
      const e = expr(m.index + m[0].length);
      if (e) f.resolves.push(strip(e));
    }
  }

  // ---- admin widgets, middlewares, URLs, plain strings ----
  f.widget = ctx.project && code.includes("defineWidgetConfig");
  if (ctx.project && code.includes("zone")) {
    const re = /\bzone\s*:\s*/g;
    let m;
    while ((m = re.exec(code))) {
      const from = m.index + m[0].length;
      if (code[from] === "[") {
        const cl = matchClose(bareOf(), from);
        for (const s of strings) {
          if (s.start > from && s.end < (cl < 0 ? from + 2000 : cl)) {
            const p = at(s.start + 1);
            f.zones.push({ lit: s.value, line: p.line, character: p.character, length: s.value.length });
          }
        }
      } else {
        const e = expr(from);
        if (e && e.lit !== undefined) f.zones.push(strip(e));
      }
    }
  }
  if (ctx.project) {
    const isMw = /[/\\]middlewares\.[cm]?[jt]s$/.test(ctx.file);
    for (const s of strings) {
      const v = s.value;
      if (!v || v.length > 200) continue;
      const p = at(s.start + 1);
      if (URL_STRING.test(v)) {
        const before = code.slice(Math.max(0, s.start - 24), s.start);
        if (/(?:from|import|require\s*\()\s*\(?\s*$/.test(before)) continue;
        const matcher = isMw && /\bmatcher\s*:\s*$/.test(before);
        const fetch = !matcher && /(?:fetch|get|post|put|patch|delete|request|head)\s*(?:<[^()=;]*>)?\(\s*$/i.test(before);
        f.urls.push({ value: v, template: s.quote === "`", matcher, fetch, line: p.line, character: p.character, length: v.length });
      } else if (s.quote !== "`" && ID_STRING.test(v)) {
        f.strs.push({ value: v, line: p.line, character: p.character, length: v.length });
      }
    }
  }


  // ---- imports (for constants kept in other files) ----
  if (ctx.project && code.includes("import")) {
    for (const m of code.matchAll(/\bimport\s+(?:type\s+)?([^;'"`]*?)\s*from\s*(["'])([^"'\n]+)\2/g)) {
      const clause = m[1].trim();
      const named = /\{([^}]*)\}/.exec(clause);
      const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
      const ns = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(clause);
      if (def) f.imports[def[1]] = { spec: m[3], name: "default" };
      if (ns) f.imports[ns[1]] = { spec: m[3], name: "*" };
      if (named) {
        for (const part of named[1].split(",")) {
          const x = /^\s*(?:type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(part);
          if (x) f.imports[x[2] || x[1]] = { spec: m[3], name: x[1] };
        }
      }
    }
  }

  // The number of items of the array between a and cl (not counting spreads, which add to d.spread).
  function countItems(a, cl, d) {
    const b = bareOf().slice(a + 1, cl);
    let depth = 0, from = 0, n = 0;
    const item = (x) => {
      const tx = b.slice(from, x).trim();
      if (!tx) return;
      if (tx.startsWith("...")) d.spread = (d.spread || 0) + 1; else n++;
    };
    for (let k = 0; k < b.length; k++) {
      const ch = b[k];
      if (ch === "{" || ch === "[" || ch === "(") depth++;
      else if (ch === "}" || ch === "]" || ch === ")") depth--;
      else if (ch === "," && depth === 0) { item(k); from = k + 1; }
    }
    item(b.length);
    return n;
  }

  // ---- Payload collections and globals ----
  if (ctx.project && code.includes("slug") && (code.includes("CollectionConfig") || code.includes("GlobalConfig") || /\b(?:collections|globals)\s*:\s*\[/.test(code))) {
    const re = /\bslug\s*:\s*/g;
    let m;
    const seen = new Set();
    while ((m = re.exec(code))) {
      const e = expr(m.index + m[0].length);
      if (!e) continue;
      const o = container(bareOf(), m.index);
      if (o < 0 || code[o] !== "{" || seen.has(o)) continue;
      const before = code.slice(Math.max(0, o - 240), o);
      const close = matchClose(bareOf(), o);
      let kind = null;
      let t = /:\s*(Collection|Global)Config\b[^=;{}]*=\s*[\w$.\s<>()]*$/.exec(before);
      if (t) kind = t[1];
      if (!kind && close > 0) {
        t = /^\s*(?:as|satisfies)\s+(Collection|Global)Config\b/.exec(code.slice(close + 1, close + 60));
        if (t) kind = t[1];
      }
      if (!kind) {
        // return { ... } in a function declared to return one, or an arrow function: (...): GlobalConfig => ({ ... })
        t = /(?:\breturn\s*\(?|=>\s*\(?)\s*$/.exec(before);
        if (t) {
          const at = o - (before.length - t.index);
          if (t[0].startsWith("return")) {
            const fn = container(bareOf(), at);
            const sig = fn >= 0 ? code.slice(Math.max(0, fn - 160), fn) : "";
            const r = /:\s*(?:Promise\s*<\s*)?(Collection|Global)Config\b\s*>?\s*(?:=>\s*)?$/.exec(sig);
            if (r) kind = r[1];
          } else {
            const r = /:\s*(Collection|Global)Config\b\s*$/.exec(code.slice(Math.max(0, at - 120), at));
            if (r) kind = r[1];
          }
        }
      }
      if (!kind) {
        const up = container(bareOf(), o);
        if (up >= 0 && code[up] === "[") {
          const w = /\b(collections|globals)\s*:\s*$/.exec(code.slice(Math.max(0, up - 40), up));
          if (w) kind = w[1] === "collections" ? "Collection" : "Global";
        }
      }
      if (!kind) continue;
      seen.add(o);
      let fields = null, spread = 0;
      if (close > 0) {
        const props = directProps(code, bareOf(), o, close);
        const fp = props.get("fields");
        if (fp && fp.value >= 0) {
          let a = fp.value;
          while (a < code.length && /\s/.test(code[a])) a++;
          if (code[a] === "[") {
            const cl = matchClose(bareOf(), a);
            if (cl > 0) { const d = { spread: 0 }; fields = countItems(a, cl, d); spread = d.spread; }
          }
        }
      }
      f.payloadDefs.push({ kind: kind.toLowerCase(), slug: strip(e), line: e.line, character: e.character, length: e.length || 0, fields, spread, start: o });
    }
  }
  // A local function declared to return a collection or global config, called with an object: its slug is a definition.
  if (ctx.project && code.includes("slug") && /\)\s*:\s*(?:Collection|Global)Config\b/.test(code)) {
    const fre = /(?:\bfunction\s+([\w$]+)|\b(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?)\s*(?:<[^>()]*>)?\s*\((?:[^()]|\([^()]*\))*\)\s*:\s*(Collection|Global)Config\b/g;
    let fm;
    while ((fm = fre.exec(code))) {
      const name = fm[1] || fm[2];
      const kind = fm[3].toLowerCase();
      const call = new RegExp("(?<![\\w$.])" + name.replace(/\$/g, "\\$") + "\\s*\\(\\s*\\{", "g");
      let cm;
      while ((cm = call.exec(code))) {
        const o = cm.index + cm[0].length - 1;
        if (o === fm.index) continue;
        const close = matchClose(bareOf(), o);
        if (close < 0) continue;
        const sp = directProps(code, bareOf(), o, close).get("slug");
        if (!sp || sp.value < 0) continue;
        const e = expr(sp.value);
        if (!e || f.payloadDefs.some((d) => d.start === o)) continue;
        f.payloadDefs.push({ kind, slug: strip(e), line: e.line, character: e.character, length: e.length || 0, fields: null, spread: 0, start: o });
        const fp = directProps(code, bareOf(), o, close).get("fields");
        if (fp && fp.value >= 0) {
          let a = fp.value;
          while (a < code.length && /\s/.test(code[a])) a++;
          if (code[a] === "[") {
            const cl = matchClose(bareOf(), a);
            if (cl > 0) f.payloadDefs[f.payloadDefs.length - 1].fields = countItems(a, cl, f.payloadDefs[f.payloadDefs.length - 1]);
          }
        }
      }
    }
  }
  // Uses: collection: "x", relationTo: "x" or ["x", "y"], and the slug of the global operations.
  if (ctx.project && (code.includes("collection") || code.includes("relationTo") || code.includes("Global"))) {
    const add = (from, via) => {
      let a = from;
      while (a < code.length && /\s/.test(code[a])) a++;
      if (code[a] === "[") {
        const cl = matchClose(bareOf(), a);
        for (const s of strings) {
          if (s.start > a && s.end < (cl < 0 ? a + 1000 : cl) && s.quote !== "`") {
            const p = at(s.start + 1);
            f.payloadUses.push({ via, lit: s.value, line: p.line, character: p.character, length: s.value.length });
          }
        }
        return;
      }
      const e = expr(a);
      if (e) f.payloadUses.push(Object.assign(strip(e), { via }));
    };
    for (const m of code.matchAll(/\b(collection|relationTo)\s*:\s*/g)) add(m.index + m[0].length, m[1]);
    if (code.includes("Global")) {
      for (const m of code.matchAll(/\b\w*Global\w*\s*(?:<[^()=;]*>)?\s*\(\s*\{/g)) {
        const o = m.index + m[0].length - 1;
        const close = matchClose(bareOf(), o);
        if (close < 0) continue;
        const sp = directProps(code, bareOf(), o, close).get("slug");
        if (sp && sp.value >= 0) add(sp.value, "global");
      }
    }
  }

  // ---- Puck components (config.components) and the blocks that use them ----
  const puckFile = code.includes("@puckeditor/") || code.includes("@measured/puck");
  if (ctx.project && code.includes("components")) {
    for (const m of code.matchAll(/\bcomponents\s*:\s*/g)) {
      const from = m.index + m[0].length;
      if (code[from] === "{") {
        const close = matchClose(bareOf(), from);
        if (close < 0) continue;
        for (const [name, pr] of directProps(code, bareOf(), from, close)) {
          let v = pr.value;
          let ok = false;
          if (v >= 0) {
            while (v < code.length && /\s/.test(code[v])) v++;
            if (code[v] === "{") {
              const vc = matchClose(bareOf(), v);
              if (vc > 0) ok = directProps(code, bareOf(), v, vc).has("render");
            } else if (puckFile && /^[A-Za-z_$][\w$]*\s*(?:,|\}|$)/.test(code.slice(v, v + 80))) ok = true;
          } else if (puckFile) ok = true;
          if (!ok || !/^[A-Za-z_$][\w$-]*$/.test(name)) continue;
          const p = at(pr.at);
          f.components.push({ name, line: p.line, character: p.character, length: name.length, typed: false });
        }
      } else if (code[from] === "[" && puckFile) {
        const cl = matchClose(bareOf(), from);
        for (const s of strings) {
          if (s.start > from && s.end < (cl < 0 ? from + 2000 : cl) && s.quote !== "`" && /^[A-Za-z_$][\w$-]*$/.test(s.value)) {
            const p = at(s.start + 1);
            f.payloadUses.push({ via: "component", lit: s.value, line: p.line, character: p.character, length: s.value.length });
          }
        }
      }
    }
  }
  if (ctx.project && code.includes("ComponentConfig")) {
    const re = new RegExp("(?:const|let|var)\\s+(" + ID + ")\\s*:\\s*ComponentConfig\\b[^=;]*=\\s*\\{", "g");
    let m;
    while ((m = re.exec(code))) {
      const o = m.index + m[0].length - 1;
      const close = matchClose(bareOf(), o);
      if (close < 0 || !directProps(code, bareOf(), o, close).has("render")) continue;
      const p = at(m.index + m[0].indexOf(m[1], 5));
      f.components.push({ name: m[1], line: p.line, character: p.character, length: m[1].length, typed: true });
    }
  }
  // A block: { type: "Hero", props: {...} }, in seed data and tests.
  if (ctx.project && code.includes("props") && code.includes("type")) {
    for (const m of code.matchAll(/\btype\s*:\s*(["'])([A-Za-z_$][\w$-]*)\1/g)) {
      const o = container(bareOf(), m.index);
      if (o < 0 || code[o] !== "{") continue;
      const close = matchClose(bareOf(), o);
      if (close < 0 || close - o > 6000 || !directProps(code, bareOf(), o, close).has("props")) continue;
      const idx = m.index + m[0].indexOf(m[2], 5);
      const p = at(idx);
      f.blocks.push({ name: m[2], line: p.line, character: p.character, length: m[2].length });
    }
  }

  // ---- playwright-bdd step definitions ----
  if (ctx.project && (ctx.steps || /\.steps?\.[cm]?[jt]sx?$/.test(ctx.file) || /[/\\]steps[/\\]/i.test(ctx.file)) && /\b(?:Given|When|Then|Step)\b/.test(code)) {
    const re = /(?<![\w$.])(?:[\w$]+\.)?(Given|When|Then|Step)\s*(?:<[^()=;]*>)?\s*\(\s*/g;
    let m;
    while ((m = re.exec(code))) {
      const i = m.index + m[0].length;
      const sv = byStart.get(i);
      if (sv) {
        if (sv.quote === "`" && sv.value.includes("${")) continue;
        const p = at(i + 1);
        f.stepDefs.push({ kw: m[1], text: sv.value.replace(/\\(["'\\])/g, "$1"), regex: false, line: p.line, character: p.character, length: sv.value.length });
      } else if (code[i] === "/" && code[i + 1] !== "/" && code[i + 1] !== "*") {
        let j = i + 1, cls = false;
        while (j < code.length && code[j] !== "\n" && (cls || code[j] !== "/")) {
          if (code[j] === "\\") j++;
          else if (code[j] === "[") cls = true;
          else if (code[j] === "]") cls = false;
          j++;
        }
        if (code[j] !== "/") continue;
        const flags = /^[a-z]*/.exec(code.slice(j + 1, j + 8))[0];
        const p = at(i);
        f.stepDefs.push({ kw: m[1], text: code.slice(i + 1, j), flags, regex: true, line: p.line, character: p.character, length: j + 1 - i });
      }
    }
  }

  // ---- routes by file convention ----
  if (ctx.route) {
    const found = [];
    for (const mth of METHODS) {
      let m = new RegExp("(?:^|\\n)[ \\t]*(?:export\\s+)?(?:async\\s+)?(?:const|function)\\s+" + mth + "\\b").exec(code);
      let off = m ? m.index + m[0].indexOf(mth) : -1;
      if (off < 0) {
        const all = [...code.matchAll(new RegExp("exports\\." + mth + "\\s*=\\s*(?!void)", "g"))];
        if (all.length) off = all[all.length - 1].index + 8;
      }
      if (off < 0) {
        m = new RegExp("export\\s*\\{[^}]*\\b" + mth + "\\b").exec(code);
        if (m) off = m.index + m[0].lastIndexOf(mth);
      }
      if (off >= 0) { const p = at(off); found.push({ method: mth, line: p.line, character: p.character }); }
    }
    f.route = { url: ctx.route, methods: found };
  }
  return f;
}

module.exports = { extract, METHODS, STEP_LINE };
