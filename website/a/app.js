// A published app: /a/<username>/<app>/. The visitor's own browser runs it, in the same sandbox as the Playground.
import { mountShell } from "/ds/shell.js";
import { apps } from "/account/api.js";
import { runInto } from "/run/runner.js";
import { fixturesFor } from "/run/examples.js";
import { GITHUB_URL } from "/site-config.js";
await mountShell();
const $ = (i) => document.getElementById(i), [, , user, slug] = location.pathname.split("/");
const b64 = (s) => { let t = ""; for (const c of new TextEncoder().encode(s)) t += String.fromCharCode(c); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
try {
  if (!user || !slug) throw Object.assign(new Error(), { missing: true });
  const app = await apps.open(user.toLowerCase(), slug);
  document.title = `${app.title} | OUMUA`; $("title").textContent = app.title; $("by").textContent = `by ${app.profiles.username}`;
  $("remix").href = `/playground/#code=${b64(app.code)}`; $("report").href = `${GITHUB_URL}/issues/new?title=${encodeURIComponent(`Report app: ${user}/${slug}`)}`; $("ai").hidden = !fixturesFor(app.code); $("box").hidden = false;
  let run = null;
  $("run").onclick = async () => { if (run) return run.stop(); run = runInto($("output"), app.code, { fixtures: fixturesFor(app.code) }); $("run").textContent = "Stop"; await run.done; run = null; $("run").textContent = "Run again"; };
} catch (x) { $("title").textContent = x.missing ? "No app here" : "Couldn't load this app"; $("by").textContent = x.missing ? "The link might be wrong, or its owner took it down." : x.message; }
