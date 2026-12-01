// JSON-RPC framing over streams (LSP base protocol).
"use strict";

// Calls onMessage(msg, raw) for each framed message read from stream.
function reader(stream, onMessage) {
  let buf = Buffer.alloc(0);
  stream.on("data", (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      const end = buf.indexOf("\r\n\r\n");
      if (end < 0) return;
      const m = /Content-Length:\s*(\d+)/i.exec(buf.subarray(0, end).toString("ascii"));
      if (!m) { buf = buf.subarray(end + 4); continue; }
      const len = Number(m[1]);
      if (buf.length < end + 4 + len) return;
      const raw = buf.subarray(0, end + 4 + len);
      const body = buf.subarray(end + 4, end + 4 + len).toString("utf8");
      buf = buf.subarray(end + 4 + len);
      let msg;
      try { msg = JSON.parse(body); } catch (e) { msg = null; }
      onMessage(msg, raw);
    }
  });
}

function frame(msg) {
  const body = Buffer.from(JSON.stringify(Object.assign({ jsonrpc: "2.0" }, msg)), "utf8");
  return Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body]);
}

module.exports = { reader, frame };
