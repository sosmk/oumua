import { mountShell } from "/ds/shell.js";
import { highlight } from "/ds/oumua-ui.js";
import { runInto } from "/run/runner.js";
import { examples } from "/run/examples.js";
import { TESTER_FORM_URL } from "/site-config.js";
mountShell("home");
const $ = (i) => document.getElementById(i); let cur, run = null;
if (TESTER_FORM_URL) { $("form").href = TESTER_FORM_URL; $("form").hidden = false; }
document.querySelectorAll("[data-oum]").forEach((x) => (x.innerHTML = highlight(x.textContent)));
const SAY = { refund: "The AI wants to refund $19. Do you let it?", typed: "Ask for a Ticket, get a Ticket.", bank: "It works without AI, too." };
function pick(id) { run?.stop(); run = null; $("go").textContent = "Run"; cur = examples.find((x) => x.id === id); $("dh").textContent = SAY[id]; $("code").innerHTML = highlight(cur.code.trim()); $("code").scrollTop = 0; $("edit").href = `/playground/?example=${id}`; document.querySelectorAll(".picks button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.x === id)); }
async function start() { const mine = (run = runInto($("out"), cur.code, { fixtures: cur.fixtures })); $("go").textContent = "Stop"; await mine.done; if (run === mine) { run = null; $("go").textContent = "Run again"; } }
document.querySelectorAll(".picks button").forEach((b) => (b.onclick = () => { pick(b.dataset.x); start(); }));
$("go").onclick = () => (run ? run.stop() : start());
pick("refund");
// The question is the demo, so it's already waiting when someone scrolls here.
const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); if (!run && !$("out").querySelector(":not(.sys)")) start(); } }, { threshold: 0.4 }); seen.observe($("out"));
fetch("/learn/content/index.json").then((r) => r.json()).then(({ lessons }) => {
  $("all").textContent = `See all ${lessons.length} lessons`;
  $("first").append(...lessons.filter((l) => l.level === "beginner").sort((a, b) => a.order - b.order).slice(0, 5).map((l) => { const li = document.createElement("li"), a = document.createElement("a"), t = document.createElement("span"); a.href = `/learn/#/${l.id}`; a.textContent = l.title; t.textContent = `${l.minutes} min`; a.append(t); li.append(a); return li; }));
}).catch(() => {});

const ua = navigator.userAgent, phone = /Android|iPhone|iPad|Mobile/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
const os = phone ? "" : /Windows/.test(ua) ? "win" : /Mac/.test(ua) ? "mac" : /Linux|X11/.test(ua) ? "linux" : "";
$("phone").hidden = !phone;
document.querySelectorAll(".dl").forEach((a) => a.classList.toggle("o-btn--primary", a.dataset.os === os));
