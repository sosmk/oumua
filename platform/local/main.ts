#!/usr/bin/env node
// Starts the OUMUA Studio Desktop workspace server. Used by the Electron app (desktop/main.js), and
// directly as `npm run studio:local` to use desktop Studio in a browser without Electron.
//   --workspace <dir>  projects folder (default ~/OUMUA Projects)
//   --data <dir>       app data folder (default: OS app-data location)
//   --port <n>         fixed port (default: random)
//   --open             open the browser
// The token comes from OUMUA_LOCAL_TOKEN (Electron passes it) or is generated. The encryption key for
// the stored API key comes from OUMUA_LOCAL_SECRET_KEY (Electron derives it from the OS keychain).
// Prints one JSON line {"ready":true,"url":…,"port":…} on stdout when listening.
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { startLocalServer } from "./server.js";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const appData = process.platform === "win32" ? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "OUMUA Studio")
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support", "OUMUA Studio")
  : path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "oumua-studio");

const s = await startLocalServer({
  workspace: arg("workspace") ?? path.join(os.homedir(), "OUMUA Projects"),
  dataDir: arg("data") ?? appData,
  port: arg("port") ? Number(arg("port")) : undefined,
  token: process.env.OUMUA_LOCAL_TOKEN || undefined,
  secretKey: process.env.OUMUA_LOCAL_SECRET_KEY || undefined,
  sandbox: process.env.OUMUA_SANDBOX,
});
delete process.env.OUMUA_LOCAL_TOKEN; delete process.env.OUMUA_LOCAL_SECRET_KEY;
process.stdout.write(JSON.stringify({ ready: true, url: s.url, port: s.port, sandbox: s.sandbox }) + "\n");
if (process.argv.includes("--open")) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  spawn(opener, [s.authUrl], { stdio: "ignore", detached: true }).on("error", () => console.error(`Open ${s.authUrl} in your browser.`)).unref();
} else if (!process.env.OUMUA_DESKTOP) console.error(`OUMUA Studio is running. Open this link (keep it private — it signs you in):\n${s.authUrl}`);
const stop = async () => { await s.close(); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
// When launched by Electron, exit if the parent goes away.
process.stdin.on("end", stop); process.stdin.resume();
