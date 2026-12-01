// A plain LSP client for smoke tests: answers server requests like Mayoi.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export class Client {
  constructor(launch, root) {
    this.root = root;
    this.configuration = launch.configuration;
    this.nextId = 1;
    this.pending = new Map();
    this.notes = [];
    this.waiters = [];
    this.buffer = Buffer.alloc(0);
    this.proc = spawn(launch.command, launch.args, { env: { ...process.env, ...(launch.env || {}) }, stdio: ["pipe", "pipe", "pipe"] });
    this.stderr = "";
    this.proc.stderr.on("data", (d) => { this.stderr += d; });
    this.proc.stdout.on("data", (c) => this.onData(c));
    this.launch = launch;
  }
  send(msg) {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
    this.proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.proc.stdin.write(body);
  }
  request(method, params) {
    const id = this.nextId++;
    this.send({ id, method, params });
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  waitNote(pred, ms = 90000) {
    const hit = this.notes.find(pred);
    if (hit) return Promise.resolve(hit);
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error("timed out waiting for notification")), ms);
      this.waiters.push({ pred, res: (m) => { clearTimeout(t); res(m); } });
    });
  }
  onMessage(m) {
    if (m.id !== undefined && m.method) {
      let result = null;
      if (m.method === "workspace/configuration") {
        result = m.params.items.map((it) => (it.section || "").split(".").filter(Boolean)
          .reduce((v, k) => (v && typeof v === "object" ? v[k] : null), this.configuration) ?? null);
      }
      this.send({ id: m.id, result });
    } else if (m.id !== undefined) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else {
      this.notes.push(m);
      for (const w of this.waiters.splice(0)) (w.pred(m) ? w.res(m) : this.waiters.push(w));
    }
  }
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const end = this.buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      const len = Number(/Content-Length: (\d+)/i.exec(this.buffer.subarray(0, end).toString())[1]);
      if (this.buffer.length < end + 4 + len) return;
      this.onMessage(JSON.parse(this.buffer.subarray(end + 4, end + 4 + len).toString()));
      this.buffer = this.buffer.subarray(end + 4 + len);
    }
  }
  async initialize() {
    const rootUri = pathToFileURL(this.root).href;
    const r = await this.request("initialize", {
      processId: process.pid, rootUri, workspaceFolders: [{ uri: rootUri, name: "fixture" }],
      initializationOptions: this.launch.initializationOptions,
      capabilities: { workspace: { configuration: true, workspaceFolders: true }, textDocument: { publishDiagnostics: {} } },
    });
    this.send({ method: "initialized", params: {} });
    return r;
  }
  uri(rel) { return pathToFileURL(join(this.root, rel)).href; }
  open(rel, languageId, text) {
    text ??= readFileSync(join(this.root, rel), "utf8");
    this.send({ method: "textDocument/didOpen", params: { textDocument: { uri: this.uri(rel), languageId, version: 1, text } } });
    return text;
  }
  // Position of the n-th occurrence of needle in rel's text, plus offset chars.
  at(rel, needle, offset = 1, n = 0) {
    const lines = readFileSync(join(this.root, rel), "utf8").split("\n");
    let seen = 0;
    for (let line = 0; line < lines.length; line++) {
      let i = -1;
      while ((i = lines[line].indexOf(needle, i + 1)) !== -1) {
        if (seen++ === n) return { textDocument: { uri: this.uri(rel) }, position: { line, character: i + offset } };
      }
    }
    throw new Error("not found: " + needle);
  }
  kill() { this.proc.kill(); }
}

// "file:line" of each location relative to root, 1-based lines.
export function places(root, locs) {
  const base = pathToFileURL(root).href + "/";
  return (Array.isArray(locs) ? locs : locs ? [locs] : []).map((l) => decodeURIComponent((l.uri ?? l.targetUri).replace(base, "")) + ":"
    + ((l.range ?? l.targetSelectionRange).start.line + 1));
}
