// Runs scripts on the folder's machine without assuming it has a POSIX shell (Windows has none).
// Pure (no Mayoi API here, so that node --test can load it): run is process.run.
//
// A job is tried with sh first, which is what macOS, Linux and SSH hosts have (and the launcher finds
// node where the editor's PATH lacks it). Where sh cannot be started, the job runs with node itself:
// node on the PATH, then the places nvm-windows and the Node installer put it. The answer is kept, so
// a folder without sh pays for the search once.

// How a script that cannot fit a command line arrives: its text and the stdin of the job are the
// JSON on stdin (Windows allows about 32,000 characters in all; the resolver has more than 100,000).
export const STDIN_BOOT = [
  "const d = JSON.parse(require('fs').readFileSync(0, 'utf8'));",
  "const s = new (require('stream').PassThrough)();",
  "s.end(d.input);",
  "Object.defineProperty(process, 'stdin', { value: s, configurable: true });",
  "new Function('require', d.script)(require);",
].join("\n");

// Runs a program with some environment variables (the first argument, JSON), without env(1).
export const SPAWN = [
  "const env = Object.assign({}, process.env, JSON.parse(process.argv[1]));",
  "const r = require('child_process').spawnSync(process.argv[2], process.argv.slice(3), { stdio: 'inherit', env });",
  "process.exit(r.status === null ? 1 : r.status);",
].join("\n");

// What cmd.exe expands (process.run passes no environment, but cmd /c echo reads it), each with the
// file it names node.exe in: nvm-windows' symlink, the Node installer, Volta's shims.
export const WINDOWS_NODE = [
  ["NVM_SYMLINK", "\\node.exe"],
  ["ProgramFiles", "\\nodejs\\node.exe"],
  ["ProgramW6432", "\\nodejs\\node.exe"],
  ["LOCALAPPDATA", "\\Volta\\bin\\node.exe"],
  ["LOCALAPPDATA", "\\Programs\\nodejs\\node.exe"],
];

const LIMIT = 16000; // characters of script and arguments that stay on the command line

// process.run rejects for a program it cannot start (Go: executable file not found in %PATH%; Windows: The
// system cannot find the file specified), and for a timeout or a lost connection, which are not that.
const message = (e) => String(e && e.message ? e.message : e);
export const missingProgram = (e) => /not found|cannot find the|no such file|not recognized|file does not exist/i.test(message(e))
  && !/ran longer than|connection|timed out/i.test(message(e));

export const NO_NODE = "node was not found. Install Node.js (on Windows with the installer or nvm-windows) and put it on the PATH.";

export function createRunner(run, launcher, prefix) {
  let shUsable = true; // false once sh could not be started
  let exe = null; // the node that worked, when sh did not

  async function direct(file, job, opts) {
    const args = job.args || [];
    const size = job.script.length + args.reduce((n, a) => n + a.length + 1, 0);
    if (size <= LIMIT) return run(file, ["-e", job.script].concat(args), Object.assign({}, opts, job.input === undefined ? {} : { input: job.input }));
    return run(file, ["-e", STDIN_BOOT].concat(args), Object.assign({}, opts, { input: JSON.stringify({ script: job.script, input: job.input || "" }) }));
  }

  async function windowsNodes() {
    const out = [];
    for (const [name, file] of WINDOWS_NODE) {
      try {
        const r = await run("cmd", ["/d", "/c", "echo", "%" + name + "%"], { timeout: 10000 });
        const dir = (r.code === 0 ? r.stdout : "").trim();
        if (dir && !dir.includes("%")) out.push(dir + file);
      } catch (e) { /* no cmd: not Windows */ }
    }
    return out;
  }

  // The job with node alone; null when no node could be started.
  async function withNode(job, opts) {
    const tries = exe ? [exe] : ["node"];
    for (let pass = 0; pass < 2; pass++) {
      for (const file of tries) {
        try {
          const r = await direct(file, job, opts);
          exe = file;
          return r;
        } catch (e) {
          if (!missingProgram(e)) throw e;
        }
      }
      if (pass === 0) {
        exe = null;
        tries.splice(0, tries.length, ...(await windowsNodes()));
      }
    }
    return null;
  }

  // job: {sh: arguments of sh, script, args, input}: sh runs sh; node runs node -e script args.
  async function go(job, opts) {
    let failed = null;
    if (shUsable && job.sh) {
      try {
        const r = await run("sh", job.sh, Object.assign({}, opts, job.input === undefined ? {} : { input: job.input }));
        if (r.code !== 127) return r;
        failed = r; // sh ran but its launcher found no node: Windows locations may
      } catch (e) {
        if (!missingProgram(e)) throw e;
        shUsable = false;
      }
    }
    const r = await withNode(job, opts);
    return r || failed || { code: 127, stdout: "", stderr: NO_NODE };
  }

  return {
    // A script for node (with the launcher that finds node for sh).
    node: (script, args, opts, input) => go({ sh: ["-c", launcher, prefix, script].concat(args), script, args, input }, opts),
    // As node, where sh gets the script's arguments as they are (the resolver in parts).
    parts: (shArgs, script, args, opts, input) => go({ sh: ["-c", launcher, prefix].concat(shArgs), script, args, input }, opts),
    // A shell script and its node twin, which prints the same.
    twin: (shArgs, script, args, opts) => go({ sh: shArgs, script, args }, opts),
    // A program with environment variables: env(1), or node where there is none.
    async env(vars, command, args, opts) {
      const list = Object.entries(vars || {});
      if (shUsable) {
        try { return await run("env", list.map(([k, v]) => k + "=" + v).concat(command, args), opts); } catch (e) { if (!missingProgram(e)) throw e; }
      }
      return go({ sh: null, script: SPAWN, args: [JSON.stringify(vars || {}), command].concat(args) }, opts);
    },
  };
}
