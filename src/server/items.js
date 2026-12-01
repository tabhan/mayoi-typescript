// The search list of Go to Medusa Definition: every workflow, step, hook, event, route, module, zone, subscriber,
// link and job as pick items ({kind, label, description, detail, file, line}), written to items.json.
"use strict";
const path = require("path");
const { original } = require("./sourcemap");

const KINDS = [
  ["workflow", "Workflows"], ["step", "Steps"], ["hook", "Workflow hooks"], ["event", "Events"], ["route", "API routes"],
  ["module", "Modules and container keys"], ["zone", "Admin widget zones"], ["subscriber", "Subscribers"], ["link", "Links"], ["job", "Scheduled jobs"],
  ["collection", "Payload collections"], ["global", "Payload globals"], ["block", "Puck blocks"], ["testStep", "Test steps"],
];

function items(R, root) {
  const out = [];
  const rel = (f) => { const r = path.relative(root, f); return (r.startsWith("..") ? f : r).split(path.sep).join("/"); };
  const add = (kind, label, description, l, core) => {
    const o = core ? original(l.file, l.line, l.character) : { file: l.file, line: l.line };
    out.push({ kind, label, description, detail: rel(o.file), file: rel(o.file), line: o.line });
  };
  const first = (xs) => xs.find((x) => !x.core) || xs[0];
  for (const [id, defs] of R.workflows) { const d = first(defs); add("workflow", id, d.core ? "workflow (Medusa)" : "workflow", d, d.core); }
  for (const [id, defs] of R.steps) { const d = first(defs); add("step", id, d.core ? "step (Medusa)" : "step", d, d.core); }
  for (const [name, defs] of R.hooks) {
    for (const d of defs) add("hook", d.workflowId ? d.workflowId + " / " + name : name, "workflow hook" + (d.core ? " (Medusa)" : ""), d, d.core);
  }
  for (const e of R.events.values()) {
    const l = first(e.decls.concat(e.emits, e.subs));
    if (!l) continue;
    add("event", e.name, "event, " + e.subs.length + " subscriber" + (e.subs.length === 1 ? "" : "s") + ", " + e.emits.length + " emitter" + (e.emits.length === 1 ? "" : "s"), l, l.core);
  }
  for (const r of R.routes) add("route", r.url, r.methods.map((m) => m.method).join(" ") + (r.core ? " (Medusa)" : ""), r, r.core);
  for (const k of R.keys.values()) {
    const m = first(k.modules.concat(k.registers));
    const l = m || first(k.consts);
    if (!l) continue;
    add("module", k.name, m ? (m.core ? "module (Medusa)" : "module" + (m.service ? " " + m.service : "")) : "container key", l, l.core);
  }
  for (const z of R.zones.values()) {
    const l = z.decl || first(z.uses);
    if (l) add("zone", z.name, "admin widget zone, " + z.uses.length + " widget" + (z.uses.length === 1 ? "" : "s"), l, !!z.decl);
  }
  for (const s of R.subscribers) add("subscriber", path.basename(s.file).replace(/\.[^.]+$/, ""), "subscriber of " + (s.events.join(", ") || "?"), s, s.core);
  for (const l of R.links) add("link", l.name, "link", l, l.core);
  for (const j of R.jobs) add("job", j.name, "job " + (j.schedule || ""), j, j.core);
  for (const c of R.collections.values()) {
    if (!c.defs.length) continue;
    const d = c.defs[0];
    const n = d.fields === null || d.fields === undefined ? "" : ", " + d.fields + " field" + (d.fields === 1 ? "" : "s");
    add(c.kind === "global" ? "global" : "collection", c.slug, "Payload " + c.kind + n + ", " + c.uses.length + " use" + (c.uses.length === 1 ? "" : "s"), d, false);
  }
  for (const c of R.components.values()) {
    if (!c.defs.length) continue;
    const d = c.defs.find((x) => !x.typed) || c.defs[0];
    add("block", c.name, "Puck component, " + c.uses.length + " use" + (c.uses.length === 1 ? "" : "s"), d, false);
  }
  for (const d of R.stepDefs) add("testStep", d.regex ? "/" + d.text + "/" : d.text, d.kw + " step", d, false);
  const order = new Map(KINDS.map(([k], i) => [k, i]));
  out.sort((a, b) => order.get(a.kind) - order.get(b.kind) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  return out;
}

module.exports = { items, KINDS };
