import { mountShell } from "/ds/shell.js";
import { highlight } from "/ds/oumua-ui.js";
import { runInto } from "/run/runner.js";
import { examples } from "/run/examples.js";
import { GITHUB_URL, TESTER_FORM_URL } from "/site-config.js";
mountShell("home");
const $ = (i) => document.getElementById(i), intro = $("out").innerHTML; let cur, run = null;
for (const [id, url] of [["gh", GITHUB_URL], ["form", TESTER_FORM_URL]]) if (url) { $(id).href = url; $(id).hidden = false; }
function pick(id) { run?.stop(); cur = examples.find((x) => x.id === id); $("code").innerHTML = highlight(cur.code.trim()); $("code").scrollTop = 0; $("edit").href = `/playground/?example=${id}`; $("out").innerHTML = intro; document.querySelectorAll(".picks button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.x === id)); }
document.querySelectorAll(".picks button").forEach((b) => (b.onclick = () => pick(b.dataset.x)));
$("go").onclick = async () => { if (run) return run.stop(); const mine = (run = runInto($("out"), cur.code, { fixtures: cur.fixtures })); $("go").textContent = "Stop"; await mine.done; if (run === mine) run = null; $("go").textContent = "Run"; };
pick("refund");
fetch("/learn/content/index.json").then((r) => r.json()).then((d) => ($("count").textContent = d.lessons.length)).catch(() => ($("count").textContent = "The"));
const ua = navigator.userAgent, phone = /Android|iPhone|iPad|Mobile/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
const os = phone ? "" : /Windows/.test(ua) ? "win" : /Mac/.test(ua) ? "mac" : /Linux|X11/.test(ua) ? "linux" : "";
$("phone").hidden = !phone;
document.querySelectorAll(".dl").forEach((a) => a.classList.toggle("o-btn--primary", a.dataset.os === os));
