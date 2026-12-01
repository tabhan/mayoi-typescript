// Source maps: the original TypeScript file and line of a place in compiled code, when the original is on disk.
"use strict";
const fs = require("fs");
const path = require("path");

const B64 = new Map([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].map((c, i) => [c, i]));

// The segments of one generated line as [genCol, source, srcLine, srcCol]; state carries the running deltas.
function decodeLine(line, state) {
  const out = [];
  let genCol = 0;
  for (const seg of line.split(",")) {
    if (!seg) continue;
    const nums = [];
    let value = 0, shift = 0;
    for (const ch of seg) {
      const d = B64.get(ch);
      if (d === undefined) return out;
      value += (d & 31) * 2 ** shift;
      if (d & 32) { shift += 5; continue; }
      nums.push(value % 2 ? -Math.floor(value / 2) : Math.floor(value / 2));
      value = 0;
      shift = 0;
    }
    genCol += nums[0];
    if (nums.length >= 4) {
      state.src += nums[1];
      state.line += nums[2];
      state.col += nums[3];
      out.push([genCol, state.src, state.line, state.col]);
    }
  }
  return out;
}

const maps = new Map(); // js file -> {sources, mappings} | null

function load(jsFile) {
  if (maps.has(jsFile)) return maps.get(jsFile);
  let m = null;
  try {
    const j = JSON.parse(fs.readFileSync(jsFile + ".map", "utf8"));
    if (Array.isArray(j.sources) && typeof j.mappings === "string") {
      const dir = path.resolve(path.dirname(jsFile), j.sourceRoot || "");
      m = { sources: j.sources.map((s) => path.resolve(dir, s)), lines: j.mappings.split(";") };
    }
  } catch (e) { /* no map */ }
  if (maps.size > 200) maps.clear();
  maps.set(jsFile, m);
  return m;
}

// {file, line, character} (0-based) of the original of a place in a compiled file, or the place itself when the
// compiled file has no map or its original is not on disk.
function original(file, line, character) {
  if (!/\.[cm]?js$/.test(file)) return { file, line, character };
  const m = load(file);
  if (!m || line >= m.lines.length) return { file, line, character };
  const state = { src: 0, line: 0, col: 0 };
  let best = null;
  for (let i = 0; i <= line; i++) {
    const segs = decodeLine(m.lines[i], state);
    if (i !== line) continue;
    for (const s of segs) if (s[0] <= character) best = s;
    if (!best && segs.length) best = segs[0];
  }
  if (!best) return { file, line, character };
  const src = m.sources[best[1]];
  let ok = false;
  try { ok = !!src && fs.statSync(src).isFile(); } catch (e) { /* not on disk */ }
  return ok ? { file: src, line: best[2], character: best[3] } : { file, line, character };
}

module.exports = { original, decodeLine };
