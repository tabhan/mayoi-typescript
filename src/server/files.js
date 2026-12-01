// Reading files with one size cap: a larger file is a bundle or data, not source worth reading.
"use strict";
const fs = require("fs");

const MAX_SIZE = 2 * 1024 * 1024;
// A longer line is minified or generated: the line scanners skip it.
const MAX_LINE = 2000;

// The text of a file, or null when it is missing, no file, or larger than max.
function readText(file, max) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > (max || MAX_SIZE)) return null;
    return fs.readFileSync(file, "utf8");
  } catch (e) { return null; }
}

// {mtime, size, text} of a file (text is null for one larger than max); null when it is missing.
async function readStat(file, max) {
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return null;
    return { mtime: st.mtimeMs, size: st.size, text: st.size > (max || MAX_SIZE) ? null : await fs.promises.readFile(file, "utf8") };
  } catch (e) { return null; }
}

// Lets other work run when the caller has held the thread for ms (default 12) since the last pause.
function pacer(ms) {
  let t = Date.now();
  return () => {
    if (Date.now() - t < (ms || 12)) return undefined;
    return new Promise((r) => setImmediate(() => { t = Date.now(); r(); }));
  };
}

// Runs fn over items, n at a time.
async function each(items, n, fn) {
  let i = 0;
  const run = async () => { while (i < items.length) await fn(items[i++]); };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

module.exports = { readText, readStat, pacer, each, MAX_SIZE, MAX_LINE };
