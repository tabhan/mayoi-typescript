// A small lexer for TypeScript / JavaScript text: where the comments and the strings are, so that the
// scanners look at code only. Not a parser: regular expression literals are told from divisions by the
// character before them, and a template's ${} holds nested strings that are skipped whole.
"use strict";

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
      let depth = 1;
      j += 2;
      while (j < n && depth) {
        const d = text[j];
        if (d === "`") { j = skipTemplate(text, j); continue; }
        if (d === "'" || d === '"') {
          let k = j + 1;
          while (k < n && text[k] !== d && text[k] !== "\n") k += text[k] === "\\" ? 2 : 1;
          j = k + 1;
          continue;
        }
        if (d === "{") depth++;
        else if (d === "}") depth--;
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
        let j = i + 1, cls = false;
        while (j < n && text[j] !== "\n" && (cls || text[j] !== "/")) {
          if (text[j] === "\\") j++;
          else if (text[j] === "[") cls = true;
          else if (text[j] === "]") cls = false;
          j++;
        }
        if (j < n && text[j] === "/") { i = j + 1; prev = "a"; continue; }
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

module.exports = { lex, bare, matchClose };
