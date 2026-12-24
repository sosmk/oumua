// Starts the OUMUA local workspace server as a child process and resolves when it is listening.
// Plain CommonJS with no Electron dependency, so it is unit-tested with Node (tests/desktop-shell.test.ts).
"use strict";
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

/**
 * @param {{ nodePath: string, serverScript: string, workspace: string, dataDir: string, secretKey?: string, electronRunAsNode?: boolean, timeoutMs?: number }} o
 * @returns {Promise<{ url: string, port: number, token: string, authUrl: string, child: import("node:child_process").ChildProcess, stop: () => void }>}
 */
function startServer(o) {
  const token = crypto.randomBytes(32).toString("hex");
  const env = { ...process.env, OUMUA_LOCAL_TOKEN: token, OUMUA_DESKTOP: "1" };
  if (o.secretKey) env.OUMUA_LOCAL_SECRET_KEY = o.secretKey;
  if (o.electronRunAsNode) env.ELECTRON_RUN_AS_NODE = "1";
  const child = spawn(o.nodePath, [o.serverScript, "--workspace", o.workspace, "--data", o.dataDir], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  return new Promise((resolve, reject) => {
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error(`the workspace server did not start in time\n${err}`)); }, o.timeoutMs ?? 20000);
    child.stderr.on("data", (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`the workspace server exited (${code})\n${err}`)); });
    child.stdout.on("data", (d) => {
      out += d;
      const nl = out.indexOf("\n");
      if (nl < 0) return;
      try {
        const m = JSON.parse(out.slice(0, nl));
        if (!m.ready) return;
        clearTimeout(timer);
        child.removeAllListeners("exit");
        const url = m.url;
        resolve({ url, port: m.port, token, authUrl: `${url}/desktop-auth?token=${token}`, child, stop: () => { try { child.stdin.end(); child.kill(); } catch { /* already gone */ } } });
      } catch (e) { clearTimeout(timer); child.kill(); reject(new Error(`unexpected output from the workspace server: ${out.slice(0, 200)}`)); }
    });
  });
}

/** True when `url` may be shown inside the app window (the local server); everything else opens in the browser. */
function isAppUrl(url, serverUrl) {
  try { const u = new URL(url), s = new URL(serverUrl); return u.origin === s.origin; } catch { return false; }
}
/** Only https links (and the app's own docs) are handed to the OS browser. */
function isSafeExternal(url) {
  try { const u = new URL(url); return u.protocol === "https:" || u.protocol === "mailto:"; } catch { return false; }
}

module.exports = { startServer, isAppUrl, isSafeExternal };
