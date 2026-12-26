// Runs code in a worker and prints into `box`. Returns { stop, done }.
import { devicePanel } from "/ds/bench.js";
const LIMIT_MS = 10_000;
export function runInto(box, code, { fixtures } = {}) {
  box.textContent = "";
  const say = (s, cls) => { const x = document.createElement("span"); if (cls) x.className = cls; x.textContent = s; box.append(x); box.scrollTop = box.scrollHeight; };
  box.previousElementSibling?.classList.contains("o-bench") && box.previousElementSibling.remove(); let bench = null;
  const w = new Worker("/run/worker.js", { type: "module" });
  let finish, timer, left = LIMIT_MS, since = 0, over = false;
  const done = new Promise((r) => (finish = r));
  const end = (r) => { if (over) return; over = true; clearTimeout(timer); w.terminate(); bench?.end(); box.querySelectorAll(".ask button").forEach((b) => (b.disabled = true)); finish(r); };
  const go = () => { since = performance.now(); timer = setTimeout(() => { say(`\n■ stopped after ${LIMIT_MS / 1000} seconds\n`, "err"); end({ ok: false }); }, left); };
  const pause = () => { clearTimeout(timer); left -= performance.now() - since; };
  w.onerror = () => { say("Could not start the Oumua compiler. Check your connection and reload the page.\n", "err"); end({ ok: false }); };
  w.onmessage = ({ data: m }) => {
    if (m.t === "ready") { go(); w.postMessage({ code, fixtures }); }
    else if (m.t === "out") say(m.s);
    else if (m.t === "test") say(`${m.ok ? "✓" : "✗"} ${m.name}${m.message ? `\n    ${m.message}` : ""}\n`, m.ok ? "ok" : "err");
    else if (m.t === "device") {
      if (m.k === "send") return say(`${m.name}: ${m.text}\n`, "sys");
      if (!bench) { pause(); bench = devicePanel({ set: (name, value) => w.postMessage({ device: name, value }), text: (name, text) => w.postMessage({ device: name, text }) }); box.before(bench.el); } // it keeps going until someone presses Stop
      bench.on(m); }
    else if (m.t === "panic") say(`\npanic: ${m.message}\n${m.trace.map((x) => `  ${x}\n`).join("")}`, "err");
    else if (m.t === "ask") {
      pause(); // waiting for a person doesn't count against the time limit
      const d = document.createElement("div"); d.className = "ask"; d.setAttribute("role", "group"); d.setAttribute("aria-label", "Approval needed");
      d.innerHTML = "<b>Approval needed</b><div></div><code></code>"; d.children[1].textContent = `AI agent '${m.agent}' wants to call:`; d.children[2].textContent = `${m.tool}(${m.input})`;
      for (const [label, yes] of [["Allow", true], ["Deny", false]]) { const b = document.createElement("button"); b.type = "button"; b.className = `o-btn${yes ? " o-btn--primary" : ""}`; b.textContent = label; b.onclick = () => { d.querySelectorAll("button").forEach((x) => x.remove()); d.append(yes ? "You allowed it." : "You denied it."); go(); w.postMessage({ answer: m.id, yes }); }; d.append(b); }
      box.append(d); box.scrollTop = box.scrollHeight; }
    else if (m.t === "done") {
      for (const d of m.diagnostics ?? []) say(`${d.line ? `${d.line}:${d.col} ` : ""}error[${d.code}]: ${d.message}${d.hint ? `\n    hint: ${d.hint}` : ""}\n`, "err");
      if (m.usedAi) say("\nAI answers here are scripted samples. No real model was called.\n", "sys");
      say(m.ok ? "\n✔ finished\n" : "\n✖ did not finish\n", m.ok ? "ok" : "err"); end(m); }
  };
  return { done, stop: () => { if (!over) say("\n■ stopped\n", "err"); end({ ok: false }); } };
}
