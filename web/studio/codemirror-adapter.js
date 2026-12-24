// CodeMirror 5 (vendored under /vendor, MIT) as Studio's full editor when Monaco's CDN is unreachable.
// Provides the same surface as the built-in editor and the Monaco adapter, wired to the language service.
import { esc } from "/ds/oumua-ui.js";

let loading = null;
export function loadCodeMirror() {
  if (window.CodeMirror) return Promise.resolve(window.CodeMirror);
  loading ??= new Promise((resolve) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/vendor/codemirror-5.65.1/codemirror.min.css"; document.head.append(css);
    const s = document.createElement("script"); s.src = "/vendor/codemirror-5.65.1/codemirror.min.js";
    s.onload = () => { defineMode(window.CodeMirror); resolve(window.CodeMirror); };
    s.onerror = () => resolve(null);
    document.head.append(s);
  });
  return loading;
}

const KW = new Set("let var function return if else while for in break continue true false class interface implements init self import export as match async await fn extend namespace native ai task agent tool test from".split(" "));
const TYPES = new Set("Integer Float String Boolean Void Never List Map Set Optional Result Task".split(" "));
function defineMode(CM) {
  CM.defineMode("oumua", () => ({
    startState: () => ({ block: false, str: false }),
    token(stream, st) {
      if (st.block) { if (stream.match(/.*?\]--/)) st.block = false; else stream.skipToEnd(); return "comment"; }
      if (st.str) { while (!stream.eol()) { const ch = stream.next(); if (ch === "\\") stream.next(); else if (ch === '"') { st.str = false; break; } } return "string"; }
      if (stream.eatSpace()) return null;
      if (stream.match("--[")) { st.block = true; return "comment"; }
      if (stream.match("--")) { stream.skipToEnd(); return "comment"; }
      if (stream.peek() === '"') { stream.next(); st.str = true; while (!stream.eol()) { const ch = stream.next(); if (ch === "\\") stream.next(); else if (ch === '"') { st.str = false; break; } } return "string"; }
      if (stream.match(/^\d[\d_]*(\.\d+)?/)) return "number";
      const w = stream.match(/^[A-Za-z_]\w*/);
      if (w) return KW.has(w[0]) ? "keyword" : TYPES.has(w[0]) || /^[A-Z]/.test(w[0]) ? "type" : "variable";
      stream.next(); return "operator";
    },
    lineComment: "--",
  }));
}

export class CodeMirrorAdapter {
  constructor(CM, host, { fontSize = 14, onChange, onCursor, onGutterClick, provider }) {
    this.CM = CM; this.provider = provider; this.marks = [];
    const wrap = document.createElement("div"); wrap.className = "cmx"; host.append(wrap);
    this.cm = CM(wrap, { mode: "oumua", lineNumbers: true, indentUnit: 4, tabSize: 4, indentWithTabs: false, gutters: ["cmx-bp", "CodeMirror-linenumbers"], extraKeys: {
      "Ctrl-Space": () => this.complete(true), "Cmd-Space": () => this.complete(true), Tab: (cm) => (this.pop ? this.accept() : cm.replaceSelection("    ")),
      Esc: () => this.closePop(), Up: () => (this.pop ? this.move(-1) : CM.Pass), Down: () => (this.pop ? this.move(1) : CM.Pass), Enter: () => (this.pop ? this.accept() : CM.Pass), F12: () => provider.definition?.(),
    } });
    this.cm.getWrapperElement().style.fontSize = `${fontSize}px`;
    this.cm.on("change", (_cm, ch) => { onChange?.(this.cm.getValue()); if (ch.origin === "+input" && /^[.\w]+$/.test(ch.text.join(""))) this.complete(false); else this.closePop(); });
    this.cm.on("cursorActivity", () => { const p = this.cm.getCursor(); onCursor?.({ line: p.line + 1, col: p.ch + 1 }); });
    this.cm.on("gutterClick", (_cm, line) => onGutterClick?.(line + 1));
    this.cm.on("blur", () => setTimeout(() => this.closePop(), 150));
    this.cm.getWrapperElement().addEventListener("mousedown", (e) => { if (e.ctrlKey || e.metaKey) setTimeout(() => provider.definition?.(), 0); });
    this.tip = document.createElement("div"); this.tip.className = "ed-tip o-hidden"; this.tip.setAttribute("role", "tooltip"); document.body.append(this.tip);
    let hoverTimer;
    this.cm.getWrapperElement().addEventListener("mousemove", (e) => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => this.hover(e), 350); });
    this.cm.getWrapperElement().addEventListener("mouseleave", () => { clearTimeout(hoverTimer); this.tip.classList.add("o-hidden"); });
    requestAnimationFrame(() => this.cm.refresh());
  }
  get value() { return this.cm.getValue(); }
  set value(v) { this.cm.setValue(v); this.cm.clearHistory(); }
  focus() { this.cm.focus(); }
  cursor() { const p = this.cm.getCursor(); return { line: p.line + 1, col: p.ch + 1 }; }
  selectionText() { return this.cm.getSelection(); }
  reveal(line, col) { this.cm.focus(); this.cm.setCursor({ line: line - 1, ch: col - 1 }); this.cm.scrollIntoView({ line: line - 1, ch: col - 1 }, 120); }
  replaceRange(start, end, text) { const a = this.cm.posFromIndex(start), b = this.cm.posFromIndex(end); this.cm.replaceRange(text, a, b); }
  setFontSize(px) { this.cm.getWrapperElement().style.fontSize = `${px}px`; this.cm.refresh(); }
  setDiagnostics(ds) {
    for (const m of this.marks) m.clear();
    this.cm.clearGutter("cmx-bp"); this.renderBps();
    this.marks = ds.map((d) => this.cm.markText({ line: d.range.line - 1, ch: d.range.col - 1 }, { line: d.range.endLine - 1, ch: d.range.endCol - 1 }, { className: d.severity === "error" ? "cmx-err" : "cmx-warn", attributes: { title: `${d.code}: ${d.message}${d.hint ? `\nhint: ${d.hint}` : ""}` } }));
    this.diags = ds;
  }
  setBreakpoints(lines) { this.bps = lines; this.renderBps(); }
  renderBps() {
    this.cm.clearGutter("cmx-bp");
    for (const l of this.bps ?? []) { const m = document.createElement("span"); m.className = "cmx-bpdot"; m.title = "Breakpoint"; this.cm.setGutterMarker(l - 1, "cmx-bp", m); }
  }
  setExecLine(n) {
    if (this.exec !== undefined) this.cm.removeLineClass(this.exec, "background", "cmx-exec");
    this.exec = n ? n - 1 : undefined;
    if (n) { this.cm.addLineClass(n - 1, "background", "cmx-exec"); this.cm.scrollIntoView({ line: n - 1, ch: 0 }, 120); }
  }

  async hover(e) {
    const pos = this.cm.coordsChar({ left: e.clientX, top: e.clientY }, "window");
    const diag = (this.diags ?? []).find((d) => d.range.line - 1 === pos.line && pos.ch >= d.range.col - 1 && pos.ch <= d.range.endCol - 1);
    const h = diag ? null : await this.provider.hover?.(pos.line + 1, pos.ch + 1).catch(() => null);
    const html = diag ? `<b>${esc(diag.code)}</b> ${esc(diag.message)}${diag.hint ? `<br><span class="o-muted">hint: ${esc(diag.hint)}</span>` : ""}` : h?.contents ? `<pre class="o-code ed-tipcode">${esc(h.contents)}</pre>` : "";
    if (!html) return this.tip.classList.add("o-hidden");
    this.tip.innerHTML = html;
    this.tip.style.position = "fixed"; this.tip.style.left = `${e.clientX + 12}px`; this.tip.style.top = `${e.clientY + 16}px`; this.tip.style.zIndex = 50;
    this.tip.classList.remove("o-hidden");
  }

  async complete(explicit) {
    const seq = (this.compSeq = (this.compSeq ?? 0) + 1);
    let p = this.cm.getCursor();
    let line = this.cm.getLine(p.line).slice(0, p.ch);
    let word = /[A-Za-z_]\w*$/.exec(line)?.[0] ?? "";
    if (!explicit && !word && !line.endsWith(".")) return this.closePop();
    const items = (await this.provider.completions?.(p.line + 1, p.ch + 1).catch(() => [])) ?? [];
    if (seq !== this.compSeq) return; // a newer request superseded this one
    p = this.cm.getCursor(); line = this.cm.getLine(p.line).slice(0, p.ch); word = /[A-Za-z_]\w*$/.exec(line)?.[0] ?? "";
    const filtered = items.filter((i) => i.label.toLowerCase().startsWith(word.toLowerCase())).slice(0, 50);
    if (!filtered.length) return this.closePop();
    this.pop?.remove(); this.pop = null;
    this.items = filtered; this.sel = 0; this.word = word;
    const coords = this.cm.cursorCoords(p, "window");
    const pop = document.createElement("div"); pop.className = "o-menu cmx-pop"; pop.setAttribute("role", "listbox");
    pop.style.cssText = `position:fixed;left:${coords.left}px;top:${coords.bottom + 2}px;z-index:60;max-height:260px;overflow:auto`;
    pop.innerHTML = filtered.map((i, k) => `<div class="o-menu-item cmx-item" role="option" data-k="${k}" aria-selected="${k === 0}"><span>${esc(i.label)}</span><span class="o-muted" style="margin-left:auto;font-size:11px">${esc(i.detail ?? i.kind ?? "")}</span></div>`).join("");
    pop.addEventListener("mousedown", (e) => { const k = e.target.closest("[data-k]")?.dataset.k; if (k !== undefined) { e.preventDefault(); this.sel = Number(k); this.accept(); } });
    document.body.append(pop); this.pop = pop;
  }
  move(d) { this.sel = (this.sel + d + this.items.length) % this.items.length; for (const el of this.pop.querySelectorAll("[data-k]")) el.setAttribute("aria-selected", Number(el.dataset.k) === this.sel); this.pop.querySelector(`[data-k="${this.sel}"]`)?.scrollIntoView({ block: "nearest" }); }
  accept() { const it = this.items[this.sel]; const p = this.cm.getCursor(); this.cm.replaceRange(it.label, { line: p.line, ch: p.ch - this.word.length }, p, "complete"); this.closePop(); }
  closePop() { this.compSeq = (this.compSeq ?? 0) + 1; this.pop?.remove(); this.pop = null; }
  hasPopup() { return !!this.pop; }
}
