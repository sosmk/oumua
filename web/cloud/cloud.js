// OUMUA Cloud dashboard: apps, deployments, logs, monitoring, workflows, storage, settings, usage.
// Routes: #/  #/new  #/usage  #/app/<name>[/<tab>]
import { api, esc, toast, dialog } from "/ds/oumua-ui.js";
import { mountShell, signInHref, fmtDate, fmtNum, el } from "/ds/shell.js";

const main = document.getElementById("main");
const user = await mountShell("cloud");
let logTimer = null;

const badge = (s) => `<span class="o-badge ${{ running: "o-badge--success", live: "o-badge--success", succeeded: "o-badge--success", crashed: "o-badge--danger", failed: "o-badge--danger", stopped: "", superseded: "", "not deployed": "o-badge--warning", building: "o-badge--warning", starting: "o-badge--warning" }[s] ?? ""}">${esc(s)}</span>`;
const bars = (pts, label) => { const m = Math.max(1, ...pts.map((p) => p.v ?? 0)); return `<div class="adm-bars" aria-label="${esc(label)}">${pts.map((p) => `<span title="${esc(p.t)}: ${p.v ?? "—"}" style="height:${((p.v ?? 0) / m) * 100}%"></span>`).join("") || '<span class="o-muted" style="background:none">No data yet</span>'}</div>`; };
async function act(fn, ok) { try { const r = await fn(); if (ok) toast(ok, "success"); route(); return r; } catch (e) { toast(e.message, "error"); } }

async function route() {
  clearInterval(logTimer);
  if (!user) { main.innerHTML = `<div class="o-empty"><h1>OUMUA Cloud</h1><p class="o-muted">Deploy OUMUA apps with health-checked releases, logs, metrics, secrets, storage and workflows.</p><a class="o-btn o-btn--primary" href="${signInHref()}">Sign in to get started</a> <a class="o-btn" href="/docs/#/guides/cloud">Read the Cloud guide</a></div>`; return; }
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  main.innerHTML = `<div class="o-loading" role="status">Loading…</div>`;
  try {
    if (parts[0] === "app" && parts[1]) await appView(decodeURIComponent(parts[1]), parts[2] ?? "overview");
    else if (parts[0] === "usage") await usage();
    else await list();
  } catch (e) { main.innerHTML = `<div class="o-empty"><h2>${e.status === 404 ? "Not found" : "Something went wrong"}</h2><p class="o-muted">${esc(e.message)}</p><a class="o-btn" href="#/">All apps</a></div>`; }
}

async function list() {
  const r = await api("/api/cloud/apps");
  main.innerHTML = `<div class="o-row" style="justify-content:space-between;margin-bottom:16px"><div><h1 style="margin:0">Cloud apps</h1><p class="o-muted">${r.apps.length} of ${r.limits.cloudApps} apps on your plan · up to ${r.limits.cloudMemoryMb} MB per app · <a href="#/usage">Usage</a></p></div><button class="o-btn o-btn--primary" id="new" ${r.apps.length >= r.limits.cloudApps ? "disabled title='Your plan limit is reached'" : ""}>New app</button></div>
    ${r.deploysEnabled ? "" : '<div class="o-alert o-alert--warning">Deployments are temporarily disabled by the operators.</div>'}
    ${r.apps.length ? `<table class="o-table"><thead><tr><th>App</th><th>Status</th><th>Release</th><th>URL</th><th>Owner</th></tr></thead><tbody>${r.apps.map((a) => `<tr><td><a href="#/app/${encodeURIComponent(a.name)}"><b>${esc(a.name)}</b></a></td><td>${badge(a.status)}</td><td>${a.live ? `v${a.live.version} · ${fmtDate(a.live.deployedAt)}` : "—"}</td><td><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.url)}</a></td><td>${esc(a.owner ?? "")}</td></tr>`).join("")}</tbody></table>`
      : `<div class="o-empty"><h2>No apps yet</h2><p class="o-muted">An OUMUA Cloud app is a project whose entry file defines <code>function handle(req: HttpRequest) -> HttpResponse</code>.</p><pre class="o-code" style="text-align:left;display:inline-block">function handle(req: HttpRequest) -> HttpResponse {\n    return HttpResponse(200, {"content-type": "text/plain"}, "Hello from \${req.path}")\n}</pre></div>`}`;
  main.querySelector("#new").onclick = newApp;
}

async function newApp() {
  const projects = (await api("/api/projects")).projects ?? [];
  const box = el(`<div class="o-stack" style="min-width:min(440px,80vw)"><div class="o-field"><label class="o-label">App name</label><input class="o-input" name="name" placeholder="my-api" pattern="[a-z][a-z0-9\\-]+" maxlength="40"><p class="o-help">Lowercase letters, digits and '-'. It becomes part of the URL.</p></div>
    <div class="o-field"><label class="o-label">Deploy from project</label><select class="o-input" name="project"><option value="">Choose later (or deploy with the CLI)</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div></div>`);
  if (await dialog("New Cloud app", box, { actions: [{ label: "Cancel", value: null }, { label: "Create app", value: "ok", primary: true }] }) !== "ok") return;
  const name = box.querySelector("[name=name]").value.trim(), projectId = box.querySelector("[name=project]").value || undefined;
  try { await api("/api/cloud/apps", { method: "POST", body: { name, projectId } }); location.hash = `#/app/${name}`; } catch (e) { toast(e.message, "error"); }
}

async function usage() {
  const u = await api("/api/cloud/usage");
  main.innerHTML = `<p><a href="#/">Cloud</a> / Usage</p><h1>Usage (last 30 days)</h1><p class="o-muted">${u.apps} of ${u.limits.cloudApps} apps · memory up to ${u.limits.cloudMemoryMb} MB per app · <a href="/account/#billing">Plan and billing</a></p>
    <table class="o-table"><thead><tr><th>App</th><th>Requests</th><th>Errors</th><th>Deploys</th><th>Storage keys</th></tr></thead><tbody>${u.perApp.map((a) => `<tr><td>${esc(a.name)}</td><td>${fmtNum(a.requests)}</td><td>${fmtNum(a.errors)}</td><td>${a.deploys}</td><td>${a.storageKeys} / 1000</td></tr>`).join("") || '<tr><td colspan="5" class="o-muted">No apps.</td></tr>'}</tbody></table>`;
}

const TABS = [["overview", "Overview"], ["deployments", "Deployments"], ["logs", "Logs"], ["monitoring", "Monitoring"], ["workflows", "Workflows"], ["storage", "Storage"], ["settings", "Settings"]];
async function appView(name, tab) {
  const { app: a } = await api(`/api/cloud/apps/${encodeURIComponent(name)}`);
  const base = `#/app/${encodeURIComponent(name)}`;
  main.innerHTML = `<p><a href="#/">Cloud</a> / ${esc(a.name)}</p><div class="o-row" style="justify-content:space-between;flex-wrap:wrap"><div><h1 style="margin:0">${esc(a.name)} ${badge(a.status)}</h1><p class="o-muted"><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.url)}</a>${a.live ? ` · v${a.live.version}` : ""}</p></div>
    <div class="o-row"><button class="o-btn o-btn--primary" id="deploy">Deploy</button>${a.status === "running" ? '<button class="o-btn" id="restart">Restart</button><button class="o-btn" id="stop">Stop</button>' : a.live ? '<button class="o-btn" id="start">Start</button>' : ""}</div></div>
    <nav class="o-tabs" role="tablist" style="margin:16px 0">${TABS.map(([k, l]) => `<a class="o-tab" role="tab" href="${base}/${k}" aria-selected="${k === tab}">${l}</a>`).join("")}</nav><section id="tab"></section>`;
  main.querySelector("#deploy").onclick = () => deploy(a);
  main.querySelector("#restart")?.addEventListener("click", () => act(() => api(`/api/cloud/apps/${name}/restart`, { method: "POST" }), "Restarted"));
  main.querySelector("#start")?.addEventListener("click", () => act(() => api(`/api/cloud/apps/${name}/start`, { method: "POST" }), "Started"));
  main.querySelector("#stop")?.addEventListener("click", () => act(() => api(`/api/cloud/apps/${name}/stop`, { method: "POST" }), "Stopped"));
  const t = main.querySelector("#tab");
  await (TABVIEWS[tab] ?? TABVIEWS.overview)(a, t, name);
}

async function deploy(a) {
  const projects = (await api("/api/projects")).projects ?? [];
  const box = el(`<div class="o-stack" style="min-width:min(440px,80vw)"><div class="o-field"><label class="o-label">Project</label><select class="o-input">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div><p class="o-help">The project is compiled and started in an isolated process. It goes live only if it starts and answers the health check (GET ${esc(a.healthPath)}); otherwise the current release keeps serving.</p></div>`);
  if (!projects.length) return toast("Create a project in Studio first, or deploy with the CLI (oumua deploy).", "warning");
  if (await dialog(`Deploy ${a.name}`, box, { actions: [{ label: "Cancel", value: null }, { label: "Deploy", value: "ok", primary: true }] }) !== "ok") return;
  const out = el(`<div style="min-width:min(640px,85vw)"><pre class="cl-log" style="height:300px">Deploying…\n</pre></div>`);
  const d = dialog(`Deploying ${a.name}`, out, { actions: [{ label: "Close", value: null }] });
  try {
    const r = await api(`/api/cloud/apps/${a.name}/deploy`, { method: "POST", body: { projectId: box.querySelector("select").value } });
    out.querySelector("pre").textContent = r.deployment.log.join("\n") + `\n\n${r.deployment.status === "live" ? `✔ v${r.deployment.version} is live` : `✖ ${r.deployment.error}`}`;
    toast(r.deployment.status === "live" ? `v${r.deployment.version} is live` : "Deployment failed", r.deployment.status === "live" ? "success" : "error");
  } catch (e) { out.querySelector("pre").textContent += `\n✖ ${e.message}`; }
  await d; route();
}

const TABVIEWS = {
  async overview(a, t, name) {
    const m = await api(`/api/cloud/apps/${name}/metrics?hours=24`);
    t.innerHTML = `<div class="adm-grid"><div class="o-card adm-stat"><span class="o-muted">Requests (24h)</span><b>${fmtNum(m.totals.requests)}</b></div><div class="o-card adm-stat"><span class="o-muted">Error rate</span><b>${(m.totals.errorRate * 100).toFixed(1)}%</b></div><div class="o-card adm-stat"><span class="o-muted">Avg response</span><b>${m.totals.avgMs ?? "—"} ms</b></div><div class="o-card adm-stat"><span class="o-muted">Memory</span><b>${a.instance?.rssMb ? `${a.instance.rssMb} MB` : "—"}</b><span class="o-help">limit ${a.memoryMb} MB</span></div></div>
      <div class="o-card"><dl class="adm-kv"><dt>Status</dt><dd>${badge(a.status)}${a.instance ? ` since ${fmtDate(a.instance.startedAt)} · ${a.instance.restarts} restarts` : ""}</dd><dt>Live release</dt><dd>${a.live ? `v${a.live.version}, deployed ${fmtDate(a.live.deployedAt)}` : "none"}</dd><dt>HTTP handler</dt><dd>${a.instance ? (a.instance.http ? "yes" : "no (actions only)") : "—"}</dd><dt>Actions</dt><dd>${a.instance?.actions?.map(esc).join(", ") || "—"}</dd><dt>Network</dt><dd>${a.allowNet ? "outbound HTTP allowed" : "disabled"}</dd><dt>AI</dt><dd>${a.aiModel ? esc(a.aiModel) : "offline mock only"}</dd><dt>Domains</dt><dd>${a.domains.map((d) => `${esc(d.hostname)} ${d.verifiedAt ? "" : "(unverified)"}`).join(", ") || "—"}</dd></dl></div>
      ${a.live ? "" : `<div class="o-card" style="margin-top:16px"><h3>Deploy your first release</h3><p class="o-muted">From the dashboard (Deploy button, choose a Studio project) or from your terminal:</p><pre class="o-code">oumua login\noumua deploy ${esc(a.name)}</pre></div>`}`;
  },

  async deployments(a, t, name) {
    const r = await api(`/api/cloud/apps/${name}/deployments`);
    t.innerHTML = r.deployments.length ? `<table class="o-table"><thead><tr><th>Version</th><th>Status</th><th>Source</th><th>By</th><th>Started</th><th></th></tr></thead><tbody>${r.deployments.map((d) => `<tr><td>v${d.version}${d.rollbackOf ? ` <span class="o-muted">(rollback to v${d.rollbackOf})</span>` : ""}</td><td>${badge(d.status)}</td><td>${esc(d.source)}</td><td>${esc(d.by ?? "")}</td><td>${fmtDate(d.createdAt)}</td><td class="o-row"><button class="o-btn o-btn--sm" data-log="${d.version}">Build log</button>${d.status === "superseded" ? `<button class="o-btn o-btn--sm" data-rb="${d.version}">Roll back to this</button>` : ""}</td></tr>`).join("")}</tbody></table>` : '<p class="o-muted">No deployments yet.</p>';
    for (const b of t.querySelectorAll("[data-log]")) b.onclick = async () => { const { deployment: d } = await api(`/api/cloud/apps/${name}/deployments/${b.dataset.log}`); dialog(`Build log v${d.version}`, el(`<div style="min-width:min(680px,85vw)"><pre class="cl-log" style="height:340px">${esc(d.log)}${d.error ? `\n\nerror: ${esc(d.error)}` : ""}</pre><p class="o-help">Files: ${d.files.map(esc).join(", ")}</p></div>`), { actions: [{ label: "Close", value: null }] }); };
    for (const b of t.querySelectorAll("[data-rb]")) b.onclick = async () => { if (await dialog("Roll back?", el(`<p>Release v${b.dataset.rb}'s code is redeployed as a new version (with the current settings and secrets). It goes live only if it passes the health check.</p>`), { actions: [{ label: "Cancel", value: null }, { label: "Roll back", value: "ok", primary: true }] }) !== "ok") return; const r2 = await act(() => api(`/api/cloud/apps/${name}/rollback`, { method: "POST", body: { version: Number(b.dataset.rb) } })); if (r2) toast(r2.deployment.status === "live" ? `v${r2.deployment.version} is live` : `Rollback failed: ${r2.deployment.error}`, r2.deployment.status === "live" ? "success" : "error"); };
  },

  async logs(a, t, name) {
    t.innerHTML = `<div class="adm-toolbar"><select class="o-input" id="stream" style="max-width:200px"><option value="">All streams</option><option>stdout</option><option>stderr</option><option>request</option><option>system</option><option>workflow</option></select><label class="o-check"><input type="checkbox" id="follow" checked> Follow</label></div><pre class="cl-log" id="log"></pre>`;
    const pre = t.querySelector("#log");
    let cursor = 0;
    const load = async (reset) => {
      const stream = t.querySelector("#stream").value;
      if (reset) { cursor = 0; pre.textContent = ""; }
      const r = await api(`/api/cloud/apps/${name}/logs?${cursor ? `after=${cursor}&` : ""}${stream ? `stream=${stream}&` : ""}limit=500`);
      for (const l of r.logs) { const s = document.createElement("span"); s.className = l.stream; s.textContent = `${l.createdAt.slice(11, 19)} ${l.version ? `v${l.version} ` : ""}[${l.stream}] ${l.message}\n`; pre.append(s); }
      cursor = r.cursor;
      if (r.logs.length) pre.scrollTop = pre.scrollHeight;
      if (!pre.textContent) pre.textContent = "No log lines yet.\n";
    };
    await load(true);
    t.querySelector("#stream").onchange = () => load(true);
    logTimer = setInterval(() => { if (t.querySelector("#follow")?.checked) load(false).catch(() => {}); }, 2000);
  },

  async monitoring(a, t, name) {
    const m = await api(`/api/cloud/apps/${name}/metrics?hours=24`);
    const s = m.series;
    t.innerHTML = `<p class="o-muted">Per-minute data for the last 24 hours (UTC).</p><div class="o-card" style="margin-bottom:16px"><h3>Requests</h3>${bars(s.map((x) => ({ t: x.minute, v: x.requests })), "requests")}</div><div class="o-card" style="margin-bottom:16px"><h3>Errors</h3>${bars(s.map((x) => ({ t: x.minute, v: x.errors })), "errors")}</div><div class="o-card" style="margin-bottom:16px"><h3>Average response time (ms)</h3>${bars(s.map((x) => ({ t: x.minute, v: x.avgMs })), "latency")}</div><div class="o-card"><h3>Memory (MB)</h3>${bars(s.map((x) => ({ t: x.minute, v: x.rssMb })), "memory")}</div>`;
  },

  async workflows(a, t, name) {
    const r = await api(`/api/cloud/apps/${name}/workflows`);
    t.innerHTML = `<p class="o-muted">Workflows chain your app's actions — functions in the entry file declared <code>function name(input: String) -> String</code> — with conditions, retries and schedules (cron, UTC).</p><p><button class="o-btn" id="newwf">New workflow</button></p>
      ${r.workflows.length ? `<table class="o-table"><thead><tr><th>Workflow</th><th>Schedule</th><th>Next run</th><th>Last run</th><th></th></tr></thead><tbody>${r.workflows.map((w) => `<tr><td><b>${esc(w.name)}</b>${w.enabled ? "" : ' <span class="o-badge">disabled</span>'}</td><td><code>${esc(w.schedule ?? "manual")}</code></td><td>${fmtDate(w.nextRunAt)}</td><td>${w.lastRun ? `${badge(w.lastRun.status)} ${fmtDate(w.lastRun.startedAt)}` : "—"}</td><td class="o-row"><button class="o-btn o-btn--sm" data-run="${esc(w.name)}">Run</button><button class="o-btn o-btn--sm" data-hist="${esc(w.name)}">History</button><button class="o-btn o-btn--sm" data-edit="${esc(w.name)}">Edit</button><button class="o-btn o-btn--sm o-btn--danger" data-del="${esc(w.name)}">Delete</button></td></tr>`).join("")}</tbody></table>` : ""}`;
    const editor = async (w) => {
      const sample = { inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, steps: [{ id: "first", action: "yourAction", input: "{{input.text}}", retries: 1 }] };
      const box = el(`<div class="o-stack" style="min-width:min(640px,85vw)"><div class="o-field"><label class="o-label">Name</label><input class="o-input" name="name" value="${esc(w?.name ?? "")}" ${w ? "disabled" : ""} placeholder="nightly-report"></div><div class="o-field"><label class="o-label">Definition (JSON)</label><textarea class="o-input cl-json" name="def">${esc(JSON.stringify(w?.definition ?? sample, null, 2))}</textarea></div><div class="o-field"><label class="o-label">Schedule (cron, UTC; empty = manual only)</label><input class="o-input" name="schedule" value="${esc(w?.schedule ?? "")}" placeholder="0 6 * * 1"></div><label class="o-check"><input type="checkbox" name="notify" ${w?.notifyOnFailure === false ? "" : "checked"}> Email me when a run fails</label></div>`);
      if (await dialog(w ? `Edit ${w.name}` : "New workflow", box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) !== "ok") return;
      let def; try { def = JSON.parse(box.querySelector("[name=def]").value); } catch { return toast("The definition isn't valid JSON", "error"); }
      act(() => api(`/api/cloud/apps/${name}/workflows/${encodeURIComponent(w?.name ?? box.querySelector("[name=name]").value.trim())}`, { method: "PUT", body: { definition: def, schedule: box.querySelector("[name=schedule]").value.trim() || null, notifyOnFailure: box.querySelector("[name=notify]").checked } }), "Workflow saved");
    };
    t.querySelector("#newwf").onclick = () => editor(null);
    for (const b of t.querySelectorAll("[data-edit]")) b.onclick = () => editor(r.workflows.find((w) => w.name === b.dataset.edit));
    for (const b of t.querySelectorAll("[data-del]")) b.onclick = () => act(() => api(`/api/cloud/apps/${name}/workflows/${b.dataset.del}`, { method: "DELETE" }), "Workflow deleted");
    for (const b of t.querySelectorAll("[data-run]")) b.onclick = async () => {
      const box = el(`<div class="o-field" style="min-width:min(480px,80vw)"><label class="o-label">Input (JSON)</label><textarea class="o-input cl-json" style="min-height:120px">{}</textarea></div>`);
      if (await dialog(`Run ${b.dataset.run}`, box, { actions: [{ label: "Cancel", value: null }, { label: "Run", value: "ok", primary: true }] }) !== "ok") return;
      let input; try { input = JSON.parse(box.querySelector("textarea").value); } catch { return toast("Input isn't valid JSON", "error"); }
      try { const res = await api(`/api/cloud/apps/${name}/workflows/${b.dataset.run}/run`, { method: "POST", body: { input } }); dialog(res.ok ? "Run succeeded" : "Run failed", el(`<pre class="cl-log" style="height:260px;min-width:min(560px,80vw)">${esc(res.steps.map((s) => `${s.status.padEnd(9)} ${s.id} (${s.action}) ${s.attempts}× ${s.ms} ms${s.error ? ` — ${s.error}` : ""}`).join("\n"))}\n\n${res.ok ? `output: ${esc(JSON.stringify(res.output, null, 2))}` : esc(res.error)}</pre>`), { actions: [{ label: "Close", value: null }] }).then(route); } catch (e) { toast(e.message, "error"); }
    };
    for (const b of t.querySelectorAll("[data-hist]")) b.onclick = async () => { const h = await api(`/api/cloud/apps/${name}/workflows/${b.dataset.hist}/runs`); dialog(`History: ${b.dataset.hist}`, el(`<div style="min-width:min(640px,85vw);max-height:60vh;overflow:auto"><table class="o-table"><thead><tr><th>Started</th><th>Trigger</th><th>Status</th><th>Steps</th></tr></thead><tbody>${h.runs.map((x) => `<tr><td>${fmtDate(x.startedAt)}</td><td>${esc(x.trigger)}</td><td>${badge(x.status)}</td><td>${x.steps.map((s) => `${esc(s.id)}: ${esc(s.status)}`).join(", ")}${x.error ? `<div class="o-help">${esc(x.error)}</div>` : ""}</td></tr>`).join("") || '<tr><td colspan="4">No runs yet.</td></tr>'}</tbody></table></div>`), { actions: [{ label: "Close", value: null }] }); };
  },

  async storage(a, t, name) {
    const r = await api(`/api/cloud/apps/${name}/storage`);
    t.innerHTML = `<p class="o-muted">Values your app saved with <code>store.set</code>. ${r.usage.keys} of ${r.usage.maxKeys} keys, ${(r.usage.bytes / 1024).toFixed(1)} KB.</p>${r.keys.length ? `<table class="o-table"><thead><tr><th>Key</th><th>Value (preview)</th><th>Size</th><th>Updated</th><th></th></tr></thead><tbody>${r.keys.map((k) => `<tr><td><code>${esc(k.key)}</code></td><td class="adm-pre">${esc(k.preview)}</td><td>${k.size} B</td><td>${fmtDate(k.updatedAt)}</td><td><button class="o-btn o-btn--sm o-btn--danger" data-k="${esc(k.key)}">Delete</button></td></tr>`).join("")}</tbody></table>` : '<p class="o-muted">Nothing stored yet.</p>'}`;
    for (const b of t.querySelectorAll("[data-k]")) b.onclick = () => act(() => api(`/api/cloud/apps/${name}/storage/${encodeURIComponent(b.dataset.k)}`, { method: "DELETE" }), "Key deleted");
  },

  async settings(a, t, name) {
    const projects = (await api("/api/projects")).projects ?? [];
    t.innerHTML = `<div class="o-card" style="margin-bottom:16px"><h3>Environment variables</h3><p class="o-help">Readable in your app with <code>env.get("NAME")</code>. Not for secrets.</p><textarea class="o-input cl-json" style="min-height:120px" id="env" placeholder="NAME=value, one per line">${esc(Object.entries(a.env).map(([k, v]) => `${k}=${v}`).join("\n"))}</textarea><p><button class="o-btn" id="saveEnv">Save variables</button></p></div>
      <div class="o-card" style="margin-bottom:16px"><h3>Secrets</h3><p class="o-help">Encrypted at rest; values are never shown again. Read them with <code>env.get("NAME")</code>.</p><ul>${a.secrets.map((s) => `<li><code>${esc(s)}</code> <button class="o-btn o-btn--sm o-btn--ghost" data-unset="${esc(s)}">Remove</button></li>`).join("") || '<li class="o-muted">No secrets.</li>'}</ul><button class="o-btn" id="addSecret">Add or replace a secret</button></div>
      <div class="o-card" style="margin-bottom:16px"><h3>Runtime</h3><form id="rt" class="o-stack" style="max-width:420px"><div class="o-field"><label class="o-label">Memory (MB)</label><input class="o-input" type="number" name="memoryMb" min="64" step="32" value="${a.memoryMb}"></div><div class="o-field"><label class="o-label">Health check path</label><input class="o-input" name="healthPath" value="${esc(a.healthPath)}"></div><label class="o-check"><input type="checkbox" name="allowNet" ${a.allowNet ? "checked" : ""}> Allow outbound HTTP (http.get / http.post)</label><div class="o-field"><label class="o-label">AI model for ai tasks/agents</label><input class="o-input" name="aiModel" value="${esc(a.aiModel ?? "")}" placeholder="empty = offline mock; e.g. anthropic:&lt;model-id&gt;"><p class="o-help">Real models also need the provider key as a secret (ANTHROPIC_API_KEY, OPENAI_API_KEY or OLLAMA_HOST).</p></div><div class="o-field"><label class="o-label">Default project</label><select class="o-input" name="projectId"><option value="">—</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div><div><button class="o-btn">Save runtime settings</button></div></form></div>
      <div class="o-card" style="margin-bottom:16px"><h3>Custom domains</h3><ul>${a.domains.map((d) => `<li>${esc(d.hostname)} ${d.verifiedAt ? '<span class="o-badge o-badge--success">verified</span>' : `<button class="o-btn o-btn--sm" data-verify="${esc(d.hostname)}">Check DNS</button>`} <button class="o-btn o-btn--sm o-btn--ghost" data-rmd="${esc(d.hostname)}">Remove</button></li>`).join("") || '<li class="o-muted">None.</li>'}</ul><button class="o-btn" id="addDomain">Add domain</button></div>
      <div class="o-card"><h3>Danger zone</h3><button class="o-btn o-btn--danger" id="del">Delete app</button></div>`;
    const q = (s) => t.querySelector(s);
    q("#saveEnv").onclick = () => { const vars = {}; for (const line of q("#env").value.split("\n")) { const s = line.trim(); if (!s) continue; const i = s.indexOf("="); if (i < 1) return toast(`Expected NAME=value: ${s}`, "error"); vars[s.slice(0, i).trim()] = s.slice(i + 1); } act(() => api(`/api/cloud/apps/${name}/env`, { method: "PUT", body: { vars } }), "Saved — restart the app to apply"); };
    q("#addSecret").onclick = async () => { const box = el(`<div class="o-stack"><div class="o-field"><label class="o-label">Name</label><input class="o-input" name="n" placeholder="API_TOKEN"></div><div class="o-field"><label class="o-label">Value</label><input class="o-input" name="v" type="password" autocomplete="off"></div></div>`); if (await dialog("Set secret", box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) === "ok") act(() => api(`/api/cloud/apps/${name}/secrets/${encodeURIComponent(box.querySelector("[name=n]").value.trim())}`, { method: "PUT", body: { value: box.querySelector("[name=v]").value } }), "Secret saved — restart the app to apply"); };
    for (const b of t.querySelectorAll("[data-unset]")) b.onclick = () => act(() => api(`/api/cloud/apps/${name}/secrets/${b.dataset.unset}`, { method: "DELETE" }), "Secret removed");
    if (a.projectId) q("[name=projectId]").value = a.projectId;
    q("#rt").onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); act(() => api(`/api/cloud/apps/${name}`, { method: "PATCH", body: { memoryMb: Number(f.get("memoryMb")), healthPath: f.get("healthPath"), allowNet: f.get("allowNet") === "on", aiModel: f.get("aiModel") || null, projectId: f.get("projectId") || null } }), "Saved — applies on the next deploy or restart"); };
    q("#addDomain").onclick = async () => { const box = el(`<div class="o-field"><label class="o-label">Hostname</label><input class="o-input" placeholder="app.example.com"></div>`); if (await dialog("Add custom domain", box, { actions: [{ label: "Cancel", value: null }, { label: "Add", value: "ok", primary: true }] }) !== "ok") return; try { const r = await api(`/api/cloud/apps/${name}/domains`, { method: "POST", body: { hostname: box.querySelector("input").value.trim() } }); await dialog("Create these DNS records", el(`<div><table class="o-table"><thead><tr><th>Type</th><th>Name</th><th>Value</th></tr></thead><tbody>${r.dns.map((d) => `<tr><td>${d.type}</td><td><code>${esc(d.name)}</code></td><td><code style="word-break:break-all">${esc(d.value)}</code></td></tr>`).join("")}</tbody></table><p class="o-help">${esc(r.note)}</p></div>`), { actions: [{ label: "Done", value: null, primary: true }] }); route(); } catch (e) { toast(e.message, "error"); } };
    for (const b of t.querySelectorAll("[data-verify]")) b.onclick = async () => { try { const r = await api(`/api/cloud/apps/${name}/domains/${b.dataset.verify}/verify`, { method: "POST" }); toast(r.verified ? "Domain verified" : r.reason, r.verified ? "success" : "warning"); route(); } catch (e) { toast(e.message, "error"); } };
    for (const b of t.querySelectorAll("[data-rmd]")) b.onclick = () => act(() => api(`/api/cloud/apps/${name}/domains/${b.dataset.rmd}`, { method: "DELETE" }), "Domain removed");
    q("#del").onclick = async () => { const box = el(`<div class="o-field"><p>This stops the app and deletes its releases, logs, secrets, storage and workflows.</p><label class="o-label">Type "${esc(name)}" to confirm</label><input class="o-input"></div>`); if (await dialog(`Delete ${name}?`, box, { actions: [{ label: "Cancel", value: null }, { label: "Delete", value: "ok", danger: true }] }) !== "ok") return; try { await api(`/api/cloud/apps/${name}`, { method: "DELETE", body: { confirm: box.querySelector("input").value } }); location.hash = "#/"; } catch (e) { toast(e.message, "error"); } };
  },
};

addEventListener("hashchange", route);
route();
