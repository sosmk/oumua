// The Playground: the real compiler checks and runs your program on your own device. Save and Publish are optional and need an account.
import { toast } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";
import { BuiltinEditor } from "/studio/editor.js";
import { runInto } from "/run/runner.js";
import { examples, fixturesFor } from "/run/examples.js";
import { appPath, apps, enabled, me, projects, signIn, slugOf } from "/account/api.js";
await mountShell("playground");
const $ = (s) => document.getElementById(s), FILE = "main.oum", DRAFT = "oumua.playground.draft";
const store = { get: () => { try { return localStorage.getItem(DRAFT); } catch { return null; } }, set: (v) => { try { localStorage.setItem(DRAFT, v); } catch { /* storage unavailable */ } } };

const worker = new Worker("/studio/ls-worker.js", { type: "module" });
let seq = 0, opened; const pending = new Map(), ready = new Promise((r) => (opened = r));
worker.onmessage = ({ data: d }) => { if (d.ready) return opened(); const p = pending.get(d.id); pending.delete(d.id); d.error ? p?.reject(new Error(d.error)) : p?.resolve(d.result); };
const ls = async (method, args = [], params) => { await ready; const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, method, params: params ?? { args } }); }); };
const sync = () => ls("setFile", [], { path: FILE, content: editor.value });
const ask = (m) => async (l, c) => { await sync(); return ls(m, [FILE, l, c]); };
let timer, project = null, saved = null; // the open saved project, and its last saved code
const changed = (v) => { if (!project) store.set(v); };
const dirty = () => project && editor.value !== saved;
const show = (p) => { project = p; $("pname").textContent = p.title; $("pname").hidden = false; document.title = `${p.title} | OUMUA Playground`; };
const close = () => { project = null; $("pname").hidden = true; saved = null; document.title = "OUMUA Playground"; };
const editor = new BuiltinEditor($("editor"), { fontSize: matchMedia("(max-width: 800px)").matches ? 16 : 15,
  onChange: (v) => { changed(v); clearTimeout(timer); timer = setTimeout(check, 250); },
  provider: { completions: ask("completions"), signatureHelp: ask("signatureHelp"), hover: ask("hover") } });
await ls("load", [], { files: { [FILE]: "" }, entry: FILE });

async function check() {
  await sync(); const all = (await ls("diagnostics"))?.[FILE] ?? [], errs = all.filter((d) => d.severity !== "warning");
  editor.setDiagnostics(all); $("diag").textContent = errs.length ? `${errs.length} problem${errs.length > 1 ? "s" : ""}` : "No problems";
  $("problems").replaceChildren(...errs.slice(0, 20).map((d) => { const b = document.createElement("button"); b.type = "button"; b.textContent = `Line ${d.range.line}: ${d.message}${d.hint ? ` (${d.hint})` : ""}`; b.onclick = () => editor.reveal(d.range.line, d.range.col); return b; }));
}
const load = (code) => { editor.value = code; check(); };
const intro = () => { $("output").innerHTML = '<span class="sys">Press Run. Your code runs on this device. It is only uploaded if you save or publish it.</span>'; };
$("examples").append(...examples.map((x) => new Option(x.title, x.id)));
$("examples").onchange = (e) => { const x = examples.find((y) => y.id === e.target.value); if (!x) return; if (dirty() && !confirm("Leave this project without saving your changes?")) { e.target.value = ""; return; } run?.stop(); close(); load(x.code); intro(); history.replaceState(null, "", `/playground/?example=${x.id}`); };

const b64 = (s) => { const b = new TextEncoder().encode(s); let t = ""; for (const c of b) t += String.fromCharCode(c); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const un64 = (s) => new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
async function open() {
  const id = new URLSearchParams(location.search).get("project");
  if (id && !location.hash && enabled) {
    if (!me()) toast("Sign in to open your saved project.", "warning");
    else try { const p = await projects.get(id); show(p); return load((saved = p.code)); }
    catch (x) { toast(x.missing || x.code === "22P02" ? "That project isn't in your account." : x.message, "error"); }
  }
  close();
  const chosen = examples.find((x) => x.id === new URLSearchParams(location.search).get("example"));
  const shared = new URLSearchParams(location.hash.slice(1)).get("code");
  if (shared) { try { return load(un64(shared)); } catch { toast("That link is damaged, so here's an example instead.", "error"); } }
  if (chosen) { $("examples").value = chosen.id; return load(chosen.code); }
  load(store.get() || examples[0].code);
}
addEventListener("hashchange", open); addEventListener("beforeunload", (e) => { if (dirty()) e.preventDefault(); });
let run = null; intro(); await open();

async function start() {
  if (run) return;
  $("run").classList.add("o-hidden"); $("stop").classList.remove("o-hidden");
  run = runInto($("output"), editor.value, { fixtures: fixturesFor(editor.value) });
  await run.done; run = null; $("run").classList.remove("o-hidden"); $("stop").classList.add("o-hidden");
}
$("run").onclick = start; $("stop").onclick = () => run?.stop();
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); start(); } });
$("format").onclick = async () => { await sync(); const f = await ls("format", [FILE]); if (f?.ok) { load(f.text); changed(f.text); } else toast("Fix the problems first, then format.", "warning"); };
$("share").onclick = async () => {
  const hash = `#code=${b64(editor.value)}`, url = `${location.origin}/playground/${hash}`; if (!project) history.replaceState(null, "", `/playground/${hash}`);
  try { await navigator.clipboard.writeText(url); toast("Link copied. The code is inside the link itself.", "success"); } catch { project ? prompt("Copy this link", url) : toast("Copy the link from your address bar.", "success"); }
};

// ---------- save and publish ----------
const dlg = $("dlg");
/** `go` runs on submit; the dialog closes if it succeeds and shows the message if it throws. */
function openDialog({ title, text, ok, name, address, go }) {
  $("dlg-t").textContent = title; $("dlg-p").textContent = text; $("dlg-ok").textContent = ok; $("dlg-e").textContent = ""; $("dlg-n").hidden = name === undefined; $("name").value = name ?? "";
  const hint = () => { const s = slugOf($("name").value); $("addr").textContent = !address ? "" : s ? location.host + appPath(me(), s) : "Use at least one letter or number."; };
  $("name").oninput = hint; hint();
  $("dlg-f").onsubmit = async (e) => {
    e.preventDefault(); $("dlg-ok").disabled = true; $("dlg-e").textContent = "";
    try { await go($("name").value.trim()); dlg.close(); } catch (x) { if (x.signedOut) { dlg.close(); needAccount(); } else $("dlg-e").textContent = x.message; }
    $("dlg-ok").disabled = false;
  };
  dlg.showModal(); if (name !== undefined) $("name").select();
}
$("dlg-no").onclick = () => dlg.close();
const needAccount = (what = "save") => openDialog({ title: "Sign in first", text: "Your code will still be here when you get back. You need to be 13 or older.", ok: "Sign in with GitHub", go: async () => { store.set(editor.value); saved = editor.value; await signIn(`/playground/?do=${what}`); } });
const checkSize = () => { if (!editor.value.trim()) throw new Error("There's no code here yet."); if (new TextEncoder().encode(editor.value).length > 100_000) throw new Error("That's over the 100 KB limit."); };
async function save() {
  if (!me()) return needAccount("save");
  if (!project) return openDialog({ title: "Save project", text: "Saved projects are private to your account.", ok: "Save", name: "", go: async (name) => {
    if (!name) throw new Error("Give it a name."); checkSize();
    const code = editor.value; show(await projects.create(name, code)); saved = code; history.replaceState(null, "", `/playground/?project=${project.id}`); toast(`Saved ${name}`, "success"); } });
  const code = editor.value; $("save").disabled = true;
  try { checkSize(); await projects.save(project.id, { code }); saved = code; toast(`Saved ${project.title}`, "success"); }
  catch (x) { if (x.signedOut) needAccount("save"); else if (x.missing) { close(); store.set(code); history.replaceState(null, "", "/playground/"); toast("That project was deleted. Press Save to keep this as a new one.", "error"); } else toast(x.message, "error"); }
  $("save").disabled = false;
}
function publish() {
  if (!me()) return needAccount("publish");
  openDialog({ title: "Publish app", text: "Anyone with the link can run it and read its code. Publishing the same name again updates it.", ok: "Publish", name: project?.title ?? "", address: true, go: async (name) => {
    const slug = slugOf(name); if (!slug) throw new Error("Use at least one letter or number in the name."); checkSize(); await apps.publish(slug, name, editor.value);
    const a = document.createElement("a"); a.href = a.textContent = location.origin + appPath(me(), slug); a.target = "_blank"; a.rel = "noopener"; a.style.color = "var(--o-lavender)";
    run?.stop(); $("output").replaceChildren("Published! Send people here:\n\n", a, "\n"); toast("Your app is live", "success"); } });
}
$("save").hidden = $("publish").hidden = !enabled; $("save").onclick = save; $("publish").onclick = publish;
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && enabled) { e.preventDefault(); if (!dlg.open) save(); } });
const todo = new URLSearchParams(location.search).get("do");
if (todo && me()) { history.replaceState(null, "", "/playground/"); todo === "publish" ? publish() : save(); }
