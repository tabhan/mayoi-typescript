// Text helpers: offsets, UTF-16 positions, URIs, incremental edits.
"use strict";
const url = require("url");

function lineStarts(text) {
  const s = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) s.push(i + 1);
  return s;
}

// LSP positions are UTF-16 based, as JS strings are: offsets map directly.
function offsetAt(starts, text, pos) {
  if (pos.line >= starts.length) return text.length;
  let end = pos.line + 1 < starts.length ? starts[pos.line + 1] - 1 : text.length;
  if (end > starts[pos.line] && text.charCodeAt(end - 1) === 13 && end < text.length) end--;
  return Math.min(starts[pos.line] + pos.character, end);
}

function positionAt(starts, offset) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return { line: lo, character: offset - starts[lo] };
}

function applyChanges(text, changes) {
  for (const c of changes) {
    if (!c.range) { text = c.text; continue; }
    const st = lineStarts(text);
    const a = offsetAt(st, text, c.range.start), b = offsetAt(st, text, c.range.end);
    text = text.slice(0, a) + c.text + text.slice(b);
  }
  return text;
}

const toPath = (u) => { try { return url.fileURLToPath(u); } catch (e) { return null; } };
const toUri = (p) => url.pathToFileURL(p).href;

module.exports = { lineStarts, offsetAt, positionAt, applyChanges, toPath, toUri };
