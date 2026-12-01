// The programs the plugin needs on the folder's machine (the language servers), and what to say
// and install when some are missing. Pure helpers (no Mayoi API here, so that node --test can load them).

// A program: {name, label, setting, packages, what, languages}: the program's file name, how to
// call it in a message, the setting that names another program or path, the npm packages that
// install it, what it serves ("TypeScript") and the languages of the files it serves (["typescript"]).

// Run as `node -e CHECK <json list of programs to look for>` through the launcher, on the folder's
// machine. Prints {node, npm, host, found: {program: path or null}}. It looks where the servers'
// resolvers look: node's own folder, then the PATH; a program given with a folder is only that file.
export const CHECK = [
  "const fs = require('fs'), path = require('path');",
  "const dirs = [path.dirname(process.execPath)].concat((process.env.PATH || '').split(path.delimiter)).filter(Boolean);",
  "const ok = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch (e) { return false; } };",
  "const exts = process.platform === 'win32' ? [''].concat((process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)) : [''];",
  "const probe = (p) => exts.map((e) => p + e).find(ok) || null;",
  "const find = (n) => (/[\\\\/]/.test(n) ? probe(n) : dirs.map((d) => probe(path.join(d, n))).find(Boolean) || null);",
  "const found = {};",
  "for (const n of JSON.parse(process.argv[1] || '[]')) found[n] = find(n);",
  "process.stdout.write(JSON.stringify({ node: process.execPath, npm: find('npm'), host: require('os').hostname(), found }));",
].join("\n");

// The programs to look for: each with the program its setting names (program) and whether that
// differs from the default (custom: never installed by the plugin).
export function wanted(programs, settings) {
  const seen = new Set();
  return programs.filter((p) => !seen.has(p.name) && seen.add(p.name)).map((p) => {
    const v = settings && settings[p.setting];
    const program = typeof v === "string" && v.trim() ? v.trim() : p.name;
    return Object.assign({}, p, { program, custom: program !== p.name });
  });
}

// Those of wanted() that the check did not find.
export function missing(list, found) {
  return list.filter((p) => !(found && found[p.program]));
}

function join(words) {
  return words.length < 3 ? words.join(" and ") : words.slice(0, -1).join(", ") + " and " + words[words.length - 1];
}

// What to tell about the missing programs: {message, packages}. packages are the npm packages to
// offer (none for a program the user's setting names: that one is only reported).
export function report(miss, host) {
  const mine = miss.filter((p) => !p.custom), theirs = miss.filter((p) => p.custom);
  const parts = [];
  if (mine.length) {
    parts.push(join(mine.map((p) => p.label)) + (mine.length > 1 ? " are" : " is") + " not installed" + (host ? " on " + host : "") + ". "
      + join([...new Set(mine.map((p) => p.what))]) + " support needs " + (mine.length > 1 ? "them" : "it") + ".");
  }
  for (const p of theirs) parts.push(p.label + " was not found as " + p.program + " (the " + p.setting + " setting)" + (host && !mine.length ? " on " + host : "") + ".");
  return { message: parts.join(" "), packages: [...new Set(mine.flatMap((p) => p.packages))] };
}

// A key of what is missing, to ask once about it.
export function missingKey(miss) {
  return miss.map((p) => p.program).sort().join("\n");
}

// The end of npm's output worth showing when an install fails.
export function npmError(stderr, stdout) {
  const lines = String(stderr || stdout || "").split("\n").map((l) => l.trim()).filter((l) => l && !/^npm (notice|warn)/i.test(l));
  const errs = lines.filter((l) => /^npm error/i.test(l) && !/A complete log of this run|debug-\d+\.log$/.test(l));
  return (errs.length ? errs : lines).slice(0, 3).join(" ").slice(0, 300) || "npm failed";
}

// The programs that serve files of language; all of them without one.
export function forLanguage(programs, language) {
  return language ? programs.filter((p) => (p.languages || []).includes(language)) : programs;
}

// Whether to tell, unasked, about the missing programs of key. stored is what asked() kept for
// the folder ({key: times}): the notification is a toast that goes away by itself, and nothing
// tells a "no" from a toast nobody saw, so it comes back when the folder opens again, max times
// in all.
export function shouldAsk(stored, key, max = 3) {
  return !(stored && typeof stored === "object" && stored[key] >= max);
}

// What to keep once a notification about key went unanswered.
export function asked(stored, key) {
  const old = stored && typeof stored === "object" ? stored : {};
  return Object.assign({}, old, { [key]: (old[key] || 0) + 1 });
}
