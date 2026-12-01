// Answers for a target: where it is defined, what uses it, and a hover text. Works on the resolved index only.
"use strict";
const path = require("path");
const { matchRoutes } = require("./index");
const { toUri } = require("./text");
const { original } = require("./sourcemap");
const { matchSteps, usesOf } = require("./steps");
const nav = require("./jsnav");

const MAX = 60;

const loc = (x) => ({ file: x.file, line: x.line, character: x.character, length: x.length || 0 });
const routeLoc = (r) => ({ file: r.file, line: r.line, character: r.character, length: 0 });
const uniq = (list) => {
  const seen = new Set();
  return list.filter((l) => { const k = l.file + ":" + l.line + ":" + l.character; return !seen.has(k) && seen.add(k); });
};
const projectFirst = (list) => list.filter((x) => !x.core).concat(list.filter((x) => x.core));

// A URL string's routes, kept per index version (many strings ask for the same routes).
function urlRoutes(R, u) {
  const cache = R._urlRoutes || (R._urlRoutes = new Map());
  const k = (u.matcher ? "m:" : "u:") + u.value;
  let v = cache.get(k);
  if (!v) cache.set(k, (v = matchRoutes(R.routes, u.value, u.matcher)));
  return v;
}

// ctx: {root, fw, file}: what the answers for module names, routes and translation keys read besides the index.
function definitions(R, t, ctx) {
  switch (t.kind) {
    case "jsModule": {
      const m = nav.moduleOf(ctx.root, ctx.fw, t.name, ctx.file);
      return m ? [{ file: m.file, line: 0, character: 0, length: 0 }] : [];
    }
    case "jsImport": {
      const p = nav.importOf(ctx.root, ctx.fw, t, ctx.file);
      return p ? [p] : [];
    }
    case "route": return uniq(ctx.fw.routes(t.name).map((r) => ({ file: r.file, line: r.line, character: 0, length: 0 })));
    case "trans": return uniq(ctx.fw.translations(t.name).map((d) => ({ file: d.file, line: d.line, character: 0, length: 0 })));
    case "event": {
      const e = R.events.get(t.name);
      if (!e) return [];
      return uniq(projectFirst(e.decls).map(loc).concat(projectFirst(e.emits).map(loc)));
    }
    case "hook": {
      const defs = R.hooks.get(t.name) || [];
      const own = t.recv ? defs.filter((d) => d.owner === t.recv) : [];
      return uniq(projectFirst(own.length ? own : defs).map(loc));
    }
    case "id": return uniq(projectFirst([].concat(R.workflows.get(t.id) || [], R.steps.get(t.id) || [])).map(loc));
    case "url": return uniq(urlRoutes(R, t).slice(0, MAX).map(routeLoc));
    case "key": {
      const k = R.keys.get(t.name);
      if (!k) return [];
      const own = projectFirst(k.modules).concat(k.registers);
      return uniq((own.length ? own : k.consts).map(loc).concat(t.constLoc ? [loc(t.constLoc)] : []));
    }
    case "zone": {
      const z = R.zones.get(t.name);
      return z && z.decl ? [loc(z.decl)] : [];
    }
    case "collection": {
      const c = R.collections.get(t.name);
      return c ? uniq(c.defs.map(loc)) : [];
    }
    case "component": {
      const c = R.components.get(t.name);
      if (!c) return [];
      const keys = c.defs.filter((d) => !d.typed);
      return uniq((keys.length ? keys : c.defs).map(loc));
    }
    case "step": return uniq(matchSteps(R, t.text).map(loc));
    default: return [];
  }
}

// References of a route or translation key: its definitions, then the JavaScript strings of the index that use it.
function frameworkRefs(R, t, ctx) {
  const defs = definitions(R, t, ctx);
  const uses = R ? R.fwUses.get(t.kind + ":" + t.name) || [] : [];
  return uniq(defs.concat(uses.map(loc)));
}

function references(R, t, ctx) {
  switch (t.kind) {
    case "route": case "trans": return frameworkRefs(R, t, ctx);
    case "event": {
      const e = R.events.get(t.name);
      if (!e) return [];
      const known = new Set(e.subs.concat(e.emits, e.decls).map((x) => x.file + ":" + x.line));
      const other = (R.strs.get(t.name) || []).filter((x) => !known.has(x.file + ":" + x.line));
      return uniq(e.subs.concat(e.emits, other).map(loc));
    }
    case "hook": {
      const defs = R.hooks.get(t.name) || [];
      let owner = t.recv || null;
      if (t.decl) { const d = defs.find((x) => x.file === t.file); owner = d ? d.owner : null; }
      const owners = new Set(defs.map((d) => d.owner));
      const hs = R.handlers.get(t.name) || [];
      return uniq((owners.size > 1 && owner ? hs.filter((h) => h.recv === owner) : hs).map(loc));
    }
    case "id": {
      const defs = new Set([].concat(R.workflows.get(t.id) || [], R.steps.get(t.id) || []).flatMap((d) => [d.file + ":" + d.line, d.file + ":" + d.idLine]));
      return uniq((R.strs.get(t.id) || []).filter((x) => !defs.has(x.file + ":" + x.line)).map(loc));
    }
    case "url": case "routeFile": {
      const mine = t.kind === "routeFile" ? [t.route] : urlRoutes(R, t);
      const set = new Set(mine);
      const out = [];
      for (const u of R.urls) {
        if (urlRoutes(R, u).some((r) => set.has(r))) out.push(loc(u));
        if (out.length >= 200) break;
      }
      return uniq(out);
    }
    case "key": {
      const k = R.keys.get(t.name);
      return k ? uniq(k.uses.map(loc)) : [];
    }
    case "zone": {
      const z = R.zones.get(t.name);
      return z ? uniq(z.uses.map(loc)) : [];
    }
    case "collection": {
      const c = R.collections.get(t.name);
      return c ? uniq(c.uses.map(loc)) : [];
    }
    case "component": {
      const c = R.components.get(t.name);
      return c ? uniq(c.uses.map(loc)) : [];
    }
    case "stepDef": return uniq(usesOf(R, t.def).map(loc).slice(0, 300));
    case "step": return uniq(matchSteps(R, t.text).flatMap((d) => usesOf(R, d)).map(loc).slice(0, 300));
    default: return [];
  }
}

// The zone's place on the page, from its name: product.details.side.after.
function describeZone(name) {
  const parts = name.split(".");
  const entity = parts[0].replace(/_/g, " ");
  const page = parts[1] || "page";
  const pos = parts.slice(2).join(".");
  const where = { before: "before the main content", after: "after the main content", "side.before": "in the side column, before its content",
    "side.after": "in the side column, after its content", side: "in the side column" }[pos];
  return "the " + entity + " " + page + " page" + (where ? ", " + where : pos ? ", " + pos : "");
}

const shorten = (v, n) => (v.length > n ? v.slice(0, n - 1) + "…" : v).replace(/\s+/g, " ");

function hover(R, t, ctx) {
  const root = ctx.root;
  const rel = (l) => {
    const r = path.relative(root, l.file);
    return (r.startsWith("..") ? l.file : r).split(path.sep).join("/") + ":" + (l.line + 1);
  };
  const list = (xs, n) => xs.slice(0, n || 6).map((x) => "- `" + rel(x) + "`").join("\n") + (xs.length > (n || 6) ? "\n- and " + (xs.length - (n || 6)) + " more" : "");
  switch (t.kind) {
    case "jsModule": {
      const m = nav.moduleOf(root, ctx.fw, t.name, ctx.file);
      return m ? "**module** `" + t.name + "` — `" + nav.rel(root, m.file) + "`" : null;
    }
    case "jsImport": {
      const p = nav.importOf(root, ctx.fw, t, ctx.file);
      if (!p) return null;
      return "**module** `" + t.module + "`" + (t.member ? " · `" + t.member + "`" : "") + " — `" + nav.rel(root, p.file) + ":" + (p.line + 1) + "`"
        + (p.snippet ? "\n```javascript\n" + p.snippet + "\n```" : "");
    }
    case "route": {
      const rs = ctx.fw.routes(t.name);
      if (!rs.length) return null;
      const r = rs[0];
      return "**route** `" + t.name + "`" + (r.path ? "\n\n`" + (r.methods.length ? r.methods.join("|") + " " : "") + r.path + "`" : "")
        + (r.controller ? "\n\n" + r.controller : "") + "\n\n`" + nav.rel(root, r.file) + ":" + (r.line + 1) + "`";
    }
    case "trans": {
      const defs = ctx.fw.translations(t.name);
      if (!defs.length) return null;
      const lines = ["**translation** `" + t.name + "`"];
      for (const d of defs.slice(0, 12)) {
        lines.push("- `" + d.locale + "` " + d.domain + ": " + (d.value ? "“" + shorten(d.value, d.locale === "en" ? 300 : 100).replace(/([\\`*_<>[\]])/g, "\\$1") + "”" : "(empty)")
          + " — `" + nav.rel(root, d.file) + ":" + (d.line + 1) + "`");
      }
      if (defs.length > 12) lines.push("- … " + (defs.length - 12) + " more");
      return lines.join("\n");
    }
    case "event": {
      const e = R.events.get(t.name);
      if (!e) return null;
      let s = "**Medusa event** `" + t.name + "`";
      if (e.decls.length) s += "\n\nConstant: `" + e.decls[0].const + "`";
      s += "\n\n" + e.subs.length + " subscriber" + (e.subs.length === 1 ? "" : "s") + ", " + e.emits.length + " emitter" + (e.emits.length === 1 ? "" : "s") + " in the source";
      if (e.subs.length) s += "\n\nSubscribers:\n" + list(projectFirst(e.subs));
      if (e.emits.length) s += "\n\nEmitted by:\n" + list(projectFirst(e.emits));
      return s;
    }
    case "hook": {
      const defs = R.hooks.get(t.name) || [];
      if (!defs.length) return null;
      const d = defs.find((x) => x.owner === t.recv) || defs.find((x) => x.file === t.file) || defs[0];
      const n = (R.handlers.get(t.name) || []).length;
      return "**Workflow hook** `" + t.name + "`" + (d.workflowId ? " of workflow `" + d.workflowId + "`" : "") + "\n\n" + n + " handler" + (n === 1 ? "" : "s") + "\n\nCreated in `" + rel(d) + "`";
    }
    case "id": {
      const w = R.workflows.get(t.id), s = R.steps.get(t.id);
      const d = (w || s || [])[0];
      if (!d) return null;
      return "**Medusa " + (w ? "workflow" : "step") + "** `" + t.id + "`\n\nDefined in `" + rel(d) + "`" + (d.varName ? " as `" + d.varName + "`" : "");
    }
    case "url": {
      const rs = urlRoutes(R, t);
      if (!rs.length) return null;
      return "**API route** " + (t.matcher ? "matched by `" + t.value + "`" : "`" + t.value + "`") + "\n\n" + rs.slice(0, 8).map((r) => "- `" + r.methods.map((m) => m.method).join(", ") + " " + r.url + "` in `" + rel(r) + "`").join("\n");
    }
    case "routeFile": {
      const r = t.route;
      return "**API route** `" + r.methods.map((m) => m.method).join(", ") + " " + r.url + "`";
    }
    case "key": {
      const k = R.keys.get(t.name);
      if (!k) return null;
      let s = "**Container key** `" + t.name + "`";
      const m = projectFirst(k.modules)[0];
      if (m) s += "\n\nModule" + (m.service ? " service `" + m.service + "`" : "") + " in `" + rel(m) + "`";
      else if (k.registers[0]) s += "\n\nRegistered in `" + rel(k.registers[0]) + "`";
      else if (k.consts[0]) s += "\n\nConstant `" + k.consts[0].const + "`";
      s += "\n\nResolved " + k.uses.length + " time" + (k.uses.length === 1 ? "" : "s") + " in the source";
      return s;
    }
    case "zone": {
      const z = R.zones.get(t.name);
      if (!z) return "**Admin widget zone** `" + t.name + "`\n\nNot a zone of this Medusa version.";
      return "**Admin widget zone** `" + t.name + "`\n\nInjects a widget into " + describeZone(t.name) + ".\n\n" + z.uses.length + " widget" + (z.uses.length === 1 ? "" : "s") + " in the source" + (z.uses.length ? ":\n" + list(z.uses) : "");
    }
    case "collection": {
      const c = R.collections.get(t.name);
      if (!c || !c.defs.length) return null;
      const d = c.defs[0];
      const n = d.fields === null || d.fields === undefined ? "" : d.fields + " field" + (d.fields === 1 ? "" : "s") + (d.spread ? " and spreads" : "");
      let s = "**Payload " + c.kind + "** `" + t.name + "`\n\nDefined in `" + rel(d) + "`" + (n ? ", " + n : "");
      s += "\n\n" + c.uses.length + " use" + (c.uses.length === 1 ? "" : "s") + " in the source" + (c.uses.length ? ":\n" + list(c.uses) : "");
      return s;
    }
    case "component": {
      const c = R.components.get(t.name);
      if (!c || !c.defs.length) return null;
      return "**Puck component** `" + t.name + "`\n\nDefined in:\n" + list(c.defs, 4) + "\n\n" + c.uses.length + " block" + (c.uses.length === 1 ? "" : "s") + " and category entr" + (c.uses.length === 1 ? "y" : "ies") + " in the source" + (c.uses.length ? ":\n" + list(c.uses) : "");
    }
    case "step": {
      const ds = matchSteps(R, t.text);
      if (!ds.length) return null;
      return "**Step definition**" + (ds.length > 1 ? "s (" + ds.length + ")" : "") + "\n\n" + ds.slice(0, 4).map((d) => "- `" + d.kw + (d.regex ? " /" + d.text + "/" : " \"" + d.text + "\"") + "` in `" + rel(d) + "`").join("\n");
    }
    case "stepDef": {
      const us = usesOf(R, t.def);
      return "**Step definition** `" + t.def.kw + (t.def.regex ? " /" + t.def.text + "/" : " \"" + t.def.text + "\"") + "`\n\n" + us.length + " feature line" + (us.length === 1 ? "" : "s") + " use" + (us.length === 1 ? "s" : "") + " it" + (us.length ? ":\n" + list(us) : "");
    }
    default: return null;
  }
}

// An LSP Location for a place; a compiled file's place becomes the original TypeScript when it is on disk.
function toLocation(l) {
  const o = original(l.file, l.line, l.character);
  const len = o.file === l.file ? l.length || 0 : 0;
  return { uri: toUri(o.file), range: { start: { line: o.line, character: o.character }, end: { line: o.line, character: o.character + len } } };
}

module.exports = { definitions, references, hover, toLocation, urlRoutes, describeZone };
