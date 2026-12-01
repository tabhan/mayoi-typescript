// Warnings from what the index knows, for the open files: an event nobody declares or emits, a widget zone that does
// not exist, a hook the workflow does not declare, an API URL that matches no route. Low noise on purpose: where the
// index cannot be sure, there is no warning.
"use strict";
const path = require("path");
const { matchRoutes, segments } = require("./index");

// The names of events that the framework builds from entity names: <module>.<entity>.<action>.
const BUILT = /^[\w-]+(?:\.[\w-]+)?\.(?:created|updated|deleted|restored|attached|detached)$/;
const ZONE = /^[a-z_]+(?:\.[a-z_]+){2,}$/;

// The first words of the framework's own event names (events of a module are emitted inside its service, which the index does not see).
function corePrefixes(R) {
  if (R._corePrefixes) return R._corePrefixes;
  const set = new Set();
  for (const e of R.events.values()) if (e.decls.some((d) => d.core)) set.add(e.name.split(".")[0]);
  return (R._corePrefixes = set);
}

// The edit distance of two short strings, or more than max.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function inMedusaPackage(index, file) {
  return index.pkgs.some((p) => p.medusa && file.startsWith(p.src + path.sep));
}

const warn = (x, message, code) => ({
  range: { start: { line: x.line, character: x.character }, end: { line: x.line, character: x.character + Math.max(1, x.length || 1) } },
  severity: 2, source: "tabhan-typescript", code, message: "Medusa: " + message,
});

// The warnings of one file, as LSP diagnostics.
function diagnosticsFor(R, index, file) {
  const f = index.facts.get(file);
  const out = [];
  if (!f || f.core) return out;
  const val = R.val;
  // Events a subscriber listens to that nothing declares or emits.
  if (f.subscriber) {
    for (const x of f.subscriber.events) {
      const n = val(x, file);
      if (!n || BUILT.test(n)) continue;
      const e = R.events.get(n);
      if (e && (e.decls.length || e.emits.length)) continue;
      if (corePrefixes(R).has(n.split(".")[0])) {
        // The framework emits its events inside module services, out of sight: only a near miss of a known name is a typo.
        const near = [...R.events.values()].find((k) => k.decls.length && k.name !== n && distance(k.name, n, 2) <= 2);
        if (near) out.push(warn(x, "\"" + n + "\" is not a known event; did you mean \"" + near.name + "\"?", "tabhan-typescript.event"));
        continue;
      }
      out.push(warn(x, "no event constant or emitter declares \"" + n + "\"", "tabhan-typescript.event"));
    }
  }
  // Widget zones that are not in the admin's list.
  if (f.widget && R.zones.size && index.zoneLocs.size) {
    for (const z of f.zones) {
      if (z.lit === undefined || !ZONE.test(z.lit)) continue;
      const zone = R.zones.get(z.lit);
      if (zone && zone.decl) continue;
      out.push(warn(z, "\"" + z.lit + "\" is not a widget zone of this Medusa version", "tabhan-typescript.zone"));
    }
  }
  // Hooks that the workflow does not create: only when the variable is exactly one workflow that the file imports under that name.
  if (f.handlers.length) {
    let all = null;
    for (const h of f.handlers) {
      if (!f.imports[h.recv]) continue;
      all = all || [...R.workflows.values()].flat();
      const ws = all.filter((w) => w.varName === h.recv);
      if (ws.length !== 1) continue;
      const w = ws[0];
      const own = [...R.hooks.values()].flat().filter((x) => x.owner === h.recv && x.file === w.file);
      if (!own.length || own.some((x) => x.name === h.name)) continue;
      out.push(warn(h, "workflow \"" + (w.id || h.recv) + "\" has no hook \"" + h.name + "\" (it has " + own.map((x) => x.name).join(", ") + ")", "tabhan-typescript.hook"));
    }
  }
  // URLs of the store and admin API that no route answers.
  if (f.urls.length && R.routes.some((r) => r.core) && inMedusaPackage(index, file)) {
    for (const u of f.urls) {
      if (!u.matcher && !u.fetch) continue;
      const segs = segments(u.value);
      if (!segs.length || (segs[0] !== "store" && segs[0] !== "admin") || !/^(?:\/|\$\{[^}]*\}\/)/.test(u.value)) continue;
      if (!u.matcher && /[*]/.test(u.value)) continue;
      if (matchRoutes(R.routes, u.value, u.matcher).length) continue;
      // A matcher also covers what is below it (/admin covers every admin route).
      if (u.matcher) {
        const base = u.value.replace(/[?#].*$/, "").split(/[*:]/)[0].replace(/\/$/, "");
        if (R.routes.some((r) => r.url === base || r.url.startsWith(base + "/"))) continue;
      }
      out.push(warn(u, (u.matcher ? "no API route matches \"" : "no API route answers \"") + u.value + "\"", "tabhan-typescript.route"));
    }
  }
  return out;
}

// Every warning of the project, {file, ...diagnostic}: for counting and checking.
function allDiagnostics(R, index) {
  const all = [];
  for (const file of index.facts.keys()) for (const d of diagnosticsFor(R, index, file)) all.push(Object.assign({ file }, d));
  return all;
}

module.exports = { diagnosticsFor, allDiagnostics };
