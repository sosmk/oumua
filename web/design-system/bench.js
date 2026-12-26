// The device panel: a slider for every input a program reads, a meter for every output it sets, and its messages.
// It shows up by itself the first time a program uses `device`.
const remembered = new Map(); // values people chose, kept for the next run on this page
export function devicePanel({ set, text }) {
  const el = document.createElement("section"), rows = new Map(); el.className = "o-bench"; el.setAttribute("aria-label", "Device"); el.innerHTML = "<div class='o-bench-rows'></div>";
  const list = el.firstChild, num = (v) => String(Math.round(v * 1000) / 1000);
  const row = (key, name) => { const r = document.createElement("div"), l = document.createElement("label"); r.className = "o-bench-row"; l.textContent = name; r.append(l); list.append(r); rows.set(key, r); return r; };
  const input = (name, value) => {
    const r = row(`in ${name}`, name), s = document.createElement("input"), n = document.createElement("input"), id = `bench-${rows.size}-${Math.random().toString(36).slice(2, 7)}`; r.classList.add("is-in");
    s.type = "range"; s.min = 0; s.max = 100; s.step = "any"; s.id = id; r.firstChild.htmlFor = id; n.type = "number"; n.step = "any"; n.setAttribute("aria-label", `${name}, exact value`);
    const show = (v, from) => { if (v < s.min) s.min = v; if (v > s.max) s.max = v; if (from !== s) s.value = v; if (from !== n) n.value = num(v); }, change = (v, from) => { if (!Number.isFinite(v)) return; remembered.set(name, v); show(v, from); set(name, v); };
    s.oninput = () => change(Math.round(s.value * 10) / 10, s); n.oninput = () => n.value !== "" && change(Number(n.value), n); r.append(s, n);
    const start = remembered.get(name) ?? value; show(start); if (start !== value) set(name, start);
  };
  const output = (name, value) => { let r = rows.get(`out ${name}`); if (!r) { r = row(`out ${name}`, name); r.classList.add("is-out"); const m = document.createElement("span"), b = document.createElement("b"); m.className = "o-bench-meter"; m.append(document.createElement("i")); r.append(m, b); r.max = 1; } r.max = Math.max(r.max, Math.abs(value)); const i = r.querySelector("i"); i.style.width = `${(Math.abs(value) / r.max) * 100}%`; i.classList.toggle("neg", value < 0); r.querySelector("b").textContent = num(value); };
  const listen = (name) => { const r = row(`ask ${name}`, name), f = document.createElement("form"); r.classList.add("is-ask"); f.innerHTML = `<input class="o-input" type="text" maxlength="500" placeholder="Send it a message"><button class="o-btn" type="submit">Send</button>`; f.firstChild.setAttribute("aria-label", `Message to ${name}`); f.onsubmit = (e) => { e.preventDefault(); if (f.firstChild.value) text(name, f.firstChild.value); f.firstChild.value = ""; }; r.append(f); };
  return { el, on(e) { if (e.k === "in") input(e.name, e.value); else if (e.k === "out") output(e.name, e.value); else if (e.k === "ask") listen(e.name); }, end() { el.classList.add("is-over"); el.querySelectorAll("form :is(input, button)").forEach((x) => (x.disabled = true)); } };
}
