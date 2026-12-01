// A small lexer for TypeScript / JavaScript text: where the comments and the strings are, so that the
// scanners look at code only. Not a parser: regular expression literals are told from divisions by the
// character before them, and a template's ${} holds nested strings that are skipped whole.
"use strict";

const MAX_REGEX = 1000;
const REGEX_AFTER = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);

// The end (index after the closing backtick) of the template that opens at i.
function skipTemplate(text, i) {
  const n = text.length;
  let j = i + 1;
  while (j < n) {
    const c = text[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "`") return j + 1;
    if (c === "$" && text[j + 1] === "{") {
      let depth = 1, prev = "{";
      j += 2;
      while (j < n && depth) {
        const d = text[j];
        if (d === "`") { j = skipTemplate(text, j); prev = "a"; continue; }
        if (d === "'" || d === '"') {
          let k = j + 1;
          while (k < n && text[k] !== d && text[k] !== "\n") k += text[k] === "\\" ? 2 : 1;
          j = k + 1;
          prev = "a";
          continue;
        }
        // A regular expression literal in the expression may hold a quote: /'/g
        if (d === "/" && text[j + 1] !== "/" && text[j + 1] !== "*" && REGEX_AFTER.has(prev)) {
          let k = j + 1, cls = false;
          const stop = Math.min(n, j + MAX_REGEX);
          while (k < stop && text[k] !== "\n" && (cls || text[k] !== "/")) {
            if (text[k] === "\\") k++;
            else if (text[k] === "[") cls = true;
            else if (text[k] === "]") cls = false;
            k++;
          }
          if (k < stop && text[k] === "/") { j = k + 1; prev = "a"; continue; }
        }
        if (d === "{") depth++;
        else if (d === "}") depth--;
        if (d > " ") prev = d;
        j++;
      }
      continue;
    }
    j++;
  }
  return n;
}

// {code, strings}: code is the text with every comment blanked (same offsets, newlines kept);
// strings are {start, end (of the closing quote), quote, value (the text between the quotes)}.
function lex(text) {
  const n = text.length;
  const strings = [];
  const comments = [];
  let prev = ""; // the last significant character
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === "/") {
      const d = text[i + 1];
      if (d === "/") {
        let j = text.indexOf("\n", i);
        if (j < 0) j = n;
        comments.push([i, j]);
        i = j;
        continue;
      }
      if (d === "*") {
        const k = text.indexOf("*/", i + 2);
        const j = k < 0 ? n : k + 2;
        comments.push([i, j]);
        i = j;
        continue;
      }
      if (prev === "" || REGEX_AFTER.has(prev)) {
        // A regular expression literal is at most MAX_REGEX long, so that a line of unclosed ones stays linear.
        let j = i + 1, cls = false;
        const stop = Math.min(n, i + MAX_REGEX);
        while (j < stop && text[j] !== "\n" && (cls || text[j] !== "/")) {
          if (text[j] === "\\") j++;
          else if (text[j] === "[") cls = true;
          else if (text[j] === "]") cls = false;
          j++;
        }
        if (j < stop && text[j] === "/") { i = j + 1; prev = "a"; continue; }
      }
      prev = c;
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      if (j > n) j = n;
      strings.push({ start: i, end: j, quote: c, value: text.slice(i + 1, j) });
      i = j + 1;
      prev = "a";
      continue;
    }
    if (c === "`") {
      const j = skipTemplate(text, i);
      strings.push({ start: i, end: j - 1, quote: "`", value: text.slice(i + 1, Math.max(i + 1, j - 1)) });
      i = j;
      prev = "a";
      continue;
    }
    if (c > " ") prev = c;
    i++;
  }
  let code = text;
  if (comments.length) {
    const parts = [];
    let at = 0;
    for (const [a, b] of comments) {
      parts.push(text.slice(at, a), text.slice(a, b).replace(/[^\n]/g, " "));
      at = b;
    }
    parts.push(text.slice(at));
    code = parts.join("");
  }
  return { code, strings };
}

// code with the text of every string blanked (the quotes stay): for matching brackets.
function bare(code, strings) {
  if (!strings.length) return code;
  const parts = [];
  let at = 0;
  for (const s of strings) {
    parts.push(code.slice(at, s.start + 1), " ".repeat(Math.max(0, s.end - s.start - 1)));
    at = s.end;
  }
  parts.push(code.slice(at));
  return parts.join("");
}

// The index of the bracket that closes the one at open (bare text), or -1.
function matchClose(text, open) {
  const o = text[open];
  const close = o === "(" ? ")" : o === "{" ? "}" : "]";
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === o) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

// The index of the bracket that holds offset off (bare text): the nearest opener before it that is not closed, or -1.
// Looks back at most 20,000 characters.
function container(text, off) {
  let depth = 0;
  for (let i = off - 1, n = 0; i >= 0 && n < 20000; i--, n++) {
    const c = text[i];
    if (c === "}" || c === "]" || c === ")") depth++;
    else if (c === "{" || c === "[" || c === "(") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

// The direct properties of the object that opens at open and closes at close: Map name -> {at (offset of the key),
// value (offset of the value, or -1 for a shorthand)}. code holds the keys, bare gives the brackets.
function directProps(code, bareText, open, close) {
  const out = new Map();
  const key = /\s*(?:([A-Za-z_$][\w$]*)|"([^"\n]*)"|'([^'\n]*)')\s*(:)?/y;
  let depth = 0, expect = true;
  for (let i = open + 1; i < close;) {
    const c = bareText[i];
    if (c === "{" || c === "[" || c === "(") { depth++; i++; continue; }
    if (c === "}" || c === "]" || c === ")") { depth--; i++; continue; }
    if (depth !== 0) { i++; continue; }
    if (c === ",") { expect = true; i++; continue; }
    if (expect && c > " ") {
      key.lastIndex = i;
      const m = key.exec(code);
      expect = false;
      if (m) {
        const name = m[1] || m[2] || m[3];
        if (!out.has(name)) out.set(name, { at: i, value: m[4] ? m.index + m[0].length : -1 });
        i = m.index + m[0].length;
        continue;
      }
    }
    i++;
  }
  return out;
}

module.exports = { lex, bare, matchClose, container, directProps };
