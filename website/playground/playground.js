// The no-account Playground: the real compiler checks and runs your program on your own device.
import { toast } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";
import { BuiltinEditor } from "/studio/editor.js";
import { runInto } from "/run/runner.js";
import { examples } from "/run/examples.js";
await mountShell("playground");
const $ = (s) => document.getElementById(s), FILE = "main.oum", DRAFT = "oumua.playground.draft";
const store = { get: () => { try { return localStorage.getItem(DRAFT); } catch { return null; } }, set: (v) => { try { localStorage.setItem(DRAFT, v); } catch { /* storage unavailable */ } } };

const worker = new Worker("/studio/ls-worker.js", { type: "module" });
let seq = 0, opened; const pending = new Map(), ready = new Promise((r) => (opened = r));
worker.onmessage = ({ data: d }) => { if (d.ready) return opened(); const p = pending.get(d.id); pending.delete(d.id); d.error ? p?.reject(new Error(d.error)) : p?.resolve(d.result); };
const ls = async (method, args = [], params) => { await ready; const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, method, params: params ?? { args } }); }); };
const sync = () => ls("setFile", [], { path: FILE, content: editor.value });
const ask = (m) => async (l, c) => { await sync(); return ls(m, [FILE, l, c]); };
let timer;
const editor = new BuiltinEditor($("editor"), { fontSize: matchMedia("(max-width: 800px)").matches ? 16 : 15,
  onChange: (v) => { store.set(v); clearTimeout(timer); timer = setTimeout(check, 250); },
  provider: { completions: ask("completions"), signatureHelp: ask("signatureHelp"), hover: ask("hover") } });
await ls("load", [], { files: { [FILE]: "" }, entry: FILE });

async function check() {
  await sync(); const all = (await ls("diagnostics"))?.[FILE] ?? [], errs = all.filter((d) => d.severity !== "warning");
  editor.setDiagnostics(all); $("diag").textContent = errs.length ? `${errs.length} problem${errs.length > 1 ? "s" : ""}` : "No problems";
  $("problems").replaceChildren(...errs.slice(0, 20).map((d) => { const b = document.createElement("button"); b.type = "button"; b.textContent = `Line ${d.range.line}: ${d.message}${d.hint ? ` (${d.hint})` : ""}`; b.onclick = () => editor.reveal(d.range.line, d.range.col); return b; }));
}
const load = (code) => { editor.value = code; check(); };
const intro = () => { $("output").innerHTML = '<span class="sys">Press Run. Your code runs on this device and is never uploaded.</span>'; };
$("examples").append(...examples.map((x) => new Option(x.title, x.id)));
$("examples").onchange = (e) => { const x = examples.find((y) => y.id === e.target.value); if (!x) return; run?.stop(); load(x.code); intro(); history.replaceState(null, "", `/playground/?example=${x.id}`); };

const b64 = (s) => { const b = new TextEncoder().encode(s); let t = ""; for (const c of b) t += String.fromCharCode(c); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const un64 = (s) => new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
function open() {
  const chosen = examples.find((x) => x.id === new URLSearchParams(location.search).get("example"));
  const shared = new URLSearchParams(location.hash.slice(1)).get("code");
  if (shared) { try { return load(un64(shared)); } catch { toast("That link is damaged, so here's an example instead.", "error"); } }
  if (chosen) { $("examples").value = chosen.id; return load(chosen.code); }
  load(store.get() || examples[0].code);
}
addEventListener("hashchange", open); intro(); open();

let run = null;
async function start() {
  if (run) return;
  $("run").classList.add("o-hidden"); $("stop").classList.remove("o-hidden");
  const names = (c) => [...c.matchAll(/\bai\s+(?:task|agent)\s+(\w+)\s*\([^)]*\)\s*->\s*([^\n{]+)/g)].map((m) => m[0].replace(/\s+/g, " ")).join("|");
  const base = examples.find((x) => Object.keys(x.fixtures).length && names(x.code) === names(editor.value));
  run = runInto($("output"), editor.value, { fixtures: base?.fixtures });
  await run.done; run = null; $("run").classList.remove("o-hidden"); $("stop").classList.add("o-hidden");
}
$("run").onclick = start; $("stop").onclick = () => run?.stop();
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); start(); } });
$("format").onclick = async () => { await sync(); const f = await ls("format", [FILE]); if (f?.ok) { load(f.text); store.set(f.text); } else toast("Fix the problems first, then format.", "warning"); };
$("share").onclick = async () => {
  const hash = `#code=${b64(editor.value)}`, url = `${location.origin}/playground/${hash}`; history.replaceState(null, "", `/playground/${hash}`);
  try { await navigator.clipboard.writeText(url); toast("Link copied. The code is inside the link itself.", "success"); } catch { toast("Copy the link from your address bar.", "success"); }
};
