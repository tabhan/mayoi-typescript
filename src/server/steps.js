// playwright-bdd steps: a step definition's pattern (a cucumber expression or a regular expression) as a regular
// expression, and the matching of a feature line against the definitions.
"use strict";

const PARAM = {
  string: "(?:\"[^\"]*\"|'[^']*')", int: "-?\\d+", float: "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)", word: "[^\\s]+", "": ".*", any: ".*",
  bigdecimal: "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)", biginteger: "-?\\d+", byte: "-?\\d+", short: "-?\\d+", long: "-?\\d+", double: "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)",
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");

// A cucumber expression as {re, prefix}: prefix is the literal text it starts with (to skip most definitions at once).
function expression(text) {
  let re = "", prefix = "", literal = true;
  const put = (r, lit) => { re += r; if (literal) { if (lit === null) literal = false; else prefix += lit; } };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && i + 1 < text.length) { put(esc(text[i + 1]), text[i + 1]); i++; continue; }
    if (c === "{") {
      const j = text.indexOf("}", i);
      if (j > 0) {
        put(PARAM[text.slice(i + 1, j)] || ".*?", null);
        i = j;
        continue;
      }
    }
    if (c === "(") {
      const j = text.indexOf(")", i);
      if (j > 0) { put("(?:" + esc(text.slice(i + 1, j)) + ")?", null); i = j; continue; }
    }
    // an alternative: words joined by a slash, as "a/b"
    if (c === "/") {
      // the word before it is already in re: rebuild as (?:before|after)
      const m = /(?:\\.|[^\s()\\{}])+$/.exec(re);
      const after = /^(?:\\.|[^\s()\\{}/])+/.exec(text.slice(i + 1));
      if (m && after && re.slice(m.index - 1, m.index) !== "\\") {
        re = re.slice(0, m.index) + "(?:" + m[0] + "|" + esc(after[0]) + ")";
        if (literal) prefix = prefix.replace(/\S*$/, "");
        literal = false;
        i += after[0].length;
        continue;
      }
    }
    put(esc(c), c);
  }
  return { re: "^" + re + "$", prefix };
}

// The matcher of a definition fact: {test(text)}; built once.
function compile(def) {
  if (def.re !== undefined) return def.re;
  let re = null, prefix = "";
  try {
    if (def.regex) {
      re = new RegExp(def.text, (def.flags || "").replace(/[^imsu]/g, ""));
      // Literal text only, up to the first escape or special character; none with the i flag or an alternation,
      // and the last character is dropped as a quantifier may follow it.
      const m = /^\^([A-Za-z0-9 ,'-]*)/.exec(def.text);
      prefix = m && !/i/.test(def.flags || "") && !def.text.includes("|") ? m[1] : "";
      if (prefix && /^[?*+{]/.test(def.text.slice(1 + prefix.length))) prefix = prefix.slice(0, -1);
    } else {
      const e = expression(def.text);
      re = new RegExp(e.re);
      prefix = e.prefix;
    }
  } catch (e) { re = null; }
  def.re = re;
  def.prefix = prefix;
  return re;
}

// The texts to try for a feature line: an outline's <placeholders> stand for a value.
function variants(text) {
  if (!/<[^<>\s][^<>]*>/.test(text)) return [text];
  return [text.replace(/<[^<>]+>/g, "\"x\""), text.replace(/<[^<>]+>/g, "1"), text.replace(/<[^<>]+>/g, "x")];
}

// The definitions (of R.stepDefs) that a feature line's text matches.
function matchSteps(R, text) {
  const cache = R._stepCache || (R._stepCache = new Map());
  let out = cache.get(text);
  if (out) return out;
  out = [];
  const vs = variants(text);
  for (const d of R.stepDefs) {
    const re = compile(d);
    if (!re) continue;
    for (const v of vs) {
      if (d.prefix && !v.startsWith(d.prefix)) continue;
      if (re.test(v)) { out.push(d); break; }
    }
  }
  cache.set(text, out);
  return out;
}

// The feature lines that use a definition.
function usesOf(R, def) {
  const cache = R._stepUses || (R._stepUses = new Map());
  let out = cache.get(def);
  if (out) return out;
  out = R.featureSteps.filter((s) => matchSteps(R, s.text).includes(def));
  cache.set(def, out);
  return out;
}

module.exports = { expression, compile, matchSteps, usesOf };
