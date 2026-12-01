// Pure helpers of Rebuild Index and the index files (no Mayoi API here, so that node --test can
// load them).

// What reindex.done holds: "<token> ok", "<token> fail <message>", or the token alone (servers
// before the result was written; taken as ok). null for an empty file.
export function parseDone(text) {
  const t = String(text || "").trim();
  if (!t) return null;
  const sp = t.search(/\s/);
  const token = sp < 0 ? t : t.slice(0, sp), rest = sp < 0 ? "" : t.slice(sp + 1).trim();
  if (/^fail(\s|$)/.test(rest)) return { token, ok: false, message: rest.slice(4).trim() };
  return { token, ok: true, message: "" };
}

// Whether the token seen in an answer file covers a build asked with token own: the same token,
// or a later one (tokens are times in ms: a build asked later read the project later).
export function reaches(seen, own) {
  const s = String(seen || "").trim();
  if (!s) return false;
  if (s === own) return true;
  return /^\d+$/.test(s) && /^\d+$/.test(own) && Number(s) >= Number(own);
}

// Whether a failed read says the file is not there (and not that the machine did not answer).
export function isMissing(error) {
  return /does not exist|no such file|not found|cannot find/i.test(String(error && error.message || error));
}

// The machine of a folder as Mayoi names remote folders (/ssh:host/path, /wsl:name/path); "" for
// a folder of this machine.
export function hostOf(root) {
  const m = /^\/(?:ssh|wsl):([^/]+)/.exec(String(root || "").replace(/\\/g, "/"));
  return m ? m[1] : "";
}

// Whether a language server of the plugin is likely running: Mayoi starts one when a file of
// its language opens. opened: the languages of the files opened in the folder.
export function serversLikely(opened, languages) {
  return languages.some((l) => opened.has(l));
}

// A cache of values made from files, kept while the files they came from are small enough in
// all: the larger lists are tens of MB as objects, and a plugin's memory is limited. get answers
// the value kept for key when the file still has that mtime and size; set keeps a value and drops
// the ones unused the longest while the sizes pass budget (the newest always stays).
export function fileCache(budget) {
  const kept = new Map(); // key -> {mtime, size, value}, the oldest use first
  return {
    get(key, st) {
      const c = kept.get(key);
      if (!c || !st || c.mtime !== st.mtime || c.size !== st.size) return undefined;
      kept.delete(key);
      kept.set(key, c);
      return c.value;
    },
    set(key, st, value) {
      kept.delete(key);
      kept.set(key, { mtime: st.mtime, size: st.size, value });
      let total = 0;
      for (const c of kept.values()) total += c.size;
      for (const [k, c] of [...kept]) {
        if (total <= budget || k === key) break;
        kept.delete(k);
        total -= c.size;
      }
    },
    keys: () => [...kept.keys()],
  };
}
