// OUMUA Studio editor. Prefers Monaco (pinned CDN build) when it can be loaded; otherwise uses the built-in
// editor below. Both are driven by the same language service, so features behave the same way.
import { esc, highlight } from "/ds/oumua-ui.js";

export const MONACO_URL = "https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs";

/** Tries to load Monaco within `ms`; resolves to the monaco namespace or null. */
export function loadMonaco(ms = 3500) {
  return new Promise((resolve) => {
    if (window.monaco) return resolve(window.monaco);
    const timer = setTimeout(() => resolve(null), ms);
    const s = document.createElement("script");
    s.src = `${MONACO_URL}/loader.js`;
    s.onerror = () => { clearTimeout(timer); resolve(null); };
    s.onload = () => {
      try {
        window.require.config({ paths: { vs: MONACO_URL } });
        window.require(["vs/editor/editor.main"], () => { clearTimeout(timer); resolve(window.monaco); }, () => { clearTimeout(timer); resolve(null); });
      } catch { clearTimeout(timer); resolve(null); }
    };
    document.head.append(s);
  });
}

/**
 * Built-in editor: textarea + highlighted overlay. Supports highlighting, line numbers, diagnostics in the gutter,
 * breakpoints, current-line marker, auto-indent, bracket closing, completion and signature popups, hover tooltips.
 * Language features are provided through callbacks so the host (Studio) can route them to the language service.
 */
export class BuiltinEditor {
  constructor(host, { onChange, onCursor, provider, onGutterClick, fontSize = 14 }) {
    const root = document.createElement("div");
    host.append(root);
    host = root;
    this.host = root;
    this.onChange = onChange; this.onCursor = onCursor; this.provider = provider; this.onGutterClick = onGutterClick;
    this.diags = []; this.breakpoints = new Set(); this.execLine = 0;
    host.classList.add("ed");
    host.innerHTML = `<div class="ed-gutter" aria-hidden="true"></div><div class="ed-body"><pre class="ed-hl" aria-hidden="true"></pre><textarea class="ed-input" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Code editor" wrap="off"></textarea></div><div class="ed-pop o-menu o-hidden" role="listbox"></div><div class="ed-tip o-hidden" role="tooltip"></div>`;
    this.gutter = host.querySelector(".ed-gutter");
    this.hl = host.querySelector(".ed-hl");
    this.ta = host.querySelector(".ed-input");
    this.pop = host.querySelector(".ed-pop");
    this.tip = host.querySelector(".ed-tip");
    this.setFontSize(fontSize);
    this.ta.addEventListener("input", () => { this.render(); this.onChange?.(this.ta.value); this.maybeTriggerPopups(); });
    this.ta.addEventListener("scroll", () => { this.hl.scrollTop = this.ta.scrollTop; this.hl.scrollLeft = this.ta.scrollLeft; this.gutter.scrollTop = this.ta.scrollTop; });
    this.ta.addEventListener("keydown", (e) => this.onKey(e));
    this.ta.addEventListener("keyup", () => this.cursorChanged());
    this.ta.addEventListener("click", (e) => { this.closePop(); this.cursorChanged(); if (e.ctrlKey || e.metaKey) this.provider?.definition?.(); });
    this.ta.addEventListener("mousemove", (e) => this.onHoverMove(e));
    this.ta.addEventListener("mouseleave", () => this.hideTip());
    this.gutter.addEventListener("click", (e) => { const ln = Number(e.target.closest("[data-line]")?.dataset.line); if (ln) this.onGutterClick?.(ln); });
  }

  setFontSize(px) { this.host.style.setProperty("--ed-font", `${px}px`); this.lineH = Math.round(px * 1.6); this.host.style.setProperty("--ed-line", `${this.lineH}px`); }
  get value() { return this.ta.value; }
  set value(v) { this.ta.value = v; this.render(); }
  focus() { this.ta.focus(); }
  setDiagnostics(d) { this.diags = d; this.render(); }
  setBreakpoints(lines) { this.breakpoints = new Set(lines); this.renderGutter(); }
  setExecLine(n) { this.execLine = n; this.render(); if (n) this.reveal(n, 1); }

  /** 1-based line/col of the caret. */
  cursor() {
    const before = this.ta.value.slice(0, this.ta.selectionStart);
    const line = before.split("\n").length;
    return { line, col: this.ta.selectionStart - before.lastIndexOf("\n") };
  }
  selectionText() { return this.ta.value.slice(this.ta.selectionStart, this.ta.selectionEnd); }
  offsetOf(line, col) { const lines = this.ta.value.split("\n"); let off = 0; for (let i = 0; i < line - 1 && i < lines.length; i++) off += lines[i].length + 1; return off + col - 1; }
  reveal(line, col) {
    const off = this.offsetOf(line, col);
    this.ta.focus();
    this.ta.setSelectionRange(off, off);
    const top = (line - 1) * this.lineH;
    if (top < this.ta.scrollTop || top > this.ta.scrollTop + this.ta.clientHeight - this.lineH * 2) this.ta.scrollTop = Math.max(0, top - this.ta.clientHeight / 3);
    this.cursorChanged();
  }
  replaceRange(start, end, text) {
    this.ta.setRangeText(text, start, end, "end");
    this.render(); this.onChange?.(this.ta.value);
  }

  render() {
    const lines = this.ta.value.split("\n");
    const diagLines = new Map();
    for (const d of this.diags) diagLines.set(d.range.line, d.severity === "error" ? "error" : diagLines.get(d.range.line) ?? "warning");
    this.hl.innerHTML = lines.map((l, i) => {
      const cls = ["ed-line", diagLines.has(i + 1) ? `ed-line--${diagLines.get(i + 1)}` : "", this.execLine === i + 1 ? "ed-line--exec" : ""].join(" ");
      return `<span class="${cls}">${highlight(l) || " "}</span>`;
    }).join("\n") + "\n";
    this.renderGutter(lines.length, diagLines);
  }
  renderGutter(n = this.ta.value.split("\n").length, diagLines) {
    if (!diagLines) { diagLines = new Map(); for (const d of this.diags) diagLines.set(d.range.line, d.severity); }
    let html = "";
    for (let i = 1; i <= n; i++) {
      const msg = this.diags.filter((d) => d.range.line === i).map((d) => `${d.code}: ${d.message}`).join("\n");
      html += `<div class="ed-ln${this.breakpoints.has(i) ? " ed-ln--bp" : ""}${diagLines.has(i) ? " ed-ln--" + diagLines.get(i) : ""}${this.execLine === i ? " ed-ln--exec" : ""}" data-line="${i}"${msg ? ` title="${esc(msg)}"` : ""}>${i}</div>`;
    }
    this.gutter.innerHTML = html;
  }

  cursorChanged() { this.onCursor?.(this.cursor()); }

  onKey(e) {
    const ta = this.ta;
    if (!this.pop.classList.contains("o-hidden") && this.popItems?.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); this.popIndex = (this.popIndex + (e.key === "ArrowDown" ? 1 : -1) + this.popItems.length) % this.popItems.length; this.drawPop(); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); this.acceptCompletion(); return; }
      if (e.key === "Escape") { e.preventDefault(); this.closePop(); return; }
    }
    if (e.key === "Escape") { this.closePop(); this.hideTip(); return; }
    if (e.key === " " && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.showCompletions(true); return; }
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        const ls = ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1;
        const strip = ta.value.slice(ls, ls + 4).match(/^ {1,4}/)?.[0].length ?? 0;
        if (strip) this.replaceRange(ls, ls + strip, "");
      } else this.replaceRange(ta.selectionStart, ta.selectionEnd, "    ");
      return;
    }
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const ls = ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1;
      const indent = ta.value.slice(ls).match(/^ */)[0];
      const prev = ta.value[ta.selectionStart - 1], next = ta.value[ta.selectionStart];
      if (prev === "{" && next === "}") { this.replaceRange(ta.selectionStart, ta.selectionEnd, `\n${indent}    \n${indent}`); const p = ta.selectionStart - indent.length - 1; ta.setSelectionRange(p, p); }
      else this.replaceRange(ta.selectionStart, ta.selectionEnd, "\n" + indent + (prev === "{" || prev === "[" || prev === "(" ? "    " : ""));
      return;
    }
    const pairs = { "(": ")", "[": "]", "{": "}", '"': '"' };
    if (pairs[e.key] && !e.ctrlKey && !e.metaKey) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (e.key === '"' && ta.value[ta.selectionStart] === '"' && !sel) { e.preventDefault(); ta.setSelectionRange(ta.selectionStart + 1, ta.selectionStart + 1); return; }
      e.preventDefault();
      const s = ta.selectionStart;
      this.replaceRange(s, ta.selectionEnd, e.key + sel + pairs[e.key]);
      ta.setSelectionRange(s + 1, s + 1 + sel.length);
      this.maybeTriggerPopups(e.key);
      return;
    }
    if ([")", "]", "}"].includes(e.key) && ta.value[ta.selectionStart] === e.key && ta.selectionStart === ta.selectionEnd) {
      e.preventDefault(); ta.setSelectionRange(ta.selectionStart + 1, ta.selectionStart + 1); return;
    }
  }

  maybeTriggerPopups(typed) {
    const ch = typed ?? this.ta.value[this.ta.selectionStart - 1];
    if (ch === "(" || ch === ",") { this.showSignature(); return; }
    if (ch === ")") { this.hideTip(); return; }
    if (ch === "." || /\w/.test(ch ?? "")) {
      const word = this.ta.value.slice(0, this.ta.selectionStart).match(/[\w.]*$/)[0];
      if (ch === "." || word.replace(/.*\./, "").length >= 2) this.showCompletions(false);
      else this.closePop();
    } else this.closePop();
  }

  caretXY() {
    const { line, col } = this.cursor();
    const charW = this.charWidth();
    return { x: 48 + (col - 1) * charW - this.ta.scrollLeft + 12, y: line * this.lineH - this.ta.scrollTop + 6 };
  }
  charWidth() {
    if (!this._cw) { const s = document.createElement("span"); s.textContent = "x".repeat(50); s.style.font = getComputedStyle(this.ta).font; s.style.position = "absolute"; s.style.visibility = "hidden"; document.body.append(s); this._cw = s.getBoundingClientRect().width / 50; s.remove(); }
    return this._cw;
  }

  async showCompletions(explicit) {
    const { line, col } = this.cursor();
    const items = await this.provider?.completions?.(line, col);
    if (!items?.length || (!explicit && this.cursor().col !== col)) { this.closePop(); return; }
    this.popItems = items.slice(0, 60); this.popIndex = 0;
    const { x, y } = this.caretXY();
    Object.assign(this.pop.style, { left: `${x}px`, top: `${y}px` });
    this.pop.classList.remove("o-hidden");
    this.drawPop();
  }
  drawPop() {
    this.pop.innerHTML = this.popItems.map((it, i) => `<button class="o-menu-item" role="option" aria-selected="${i === this.popIndex}" data-i="${i}"><span class="ed-kind ed-kind--${it.kind}">${it.kind[0]}</span><span class="o-grow">${esc(it.label)}</span><span class="o-muted ed-detail">${esc((it.detail ?? "").split("\n")[0].slice(0, 60))}</span></button>`).join("");
    this.pop.querySelectorAll("[data-i]").forEach((b) => b.onmousedown = (e) => { e.preventDefault(); this.popIndex = Number(b.dataset.i); this.acceptCompletion(); });
    this.pop.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  acceptCompletion() {
    const it = this.popItems[this.popIndex];
    const end = this.ta.selectionStart;
    let start = end;
    while (start > 0 && /\w/.test(this.ta.value[start - 1])) start--;
    this.replaceRange(start, end, it.label);
    this.closePop();
  }
  closePop() { this.pop.classList.add("o-hidden"); this.popItems = []; }

  async showSignature() {
    const { line, col } = this.cursor();
    const sig = await this.provider?.signatureHelp?.(line, col);
    if (!sig) { this.hideTip(); return; }
    const parts = sig.params.map((p, i) => i === sig.activeParameter ? `<b>${esc(p)}</b>` : esc(p));
    const head = sig.label.slice(0, sig.label.indexOf("("));
    const tail = sig.label.slice(sig.label.lastIndexOf(")") + 1);
    this.showTip(`<code>${esc(head)}(${parts.join(", ")})${esc(tail)}</code>${sig.doc ? `<div class="o-muted">${esc(sig.doc)}</div>` : ""}`, this.caretXY(), "sig");
  }

  onHoverMove(e) {
    clearTimeout(this._hoverT);
    if (this.tipKind === "sig") return;
    const rect = this.ta.getBoundingClientRect();
    const line = Math.floor((e.clientY - rect.top + this.ta.scrollTop - 8) / this.lineH) + 1;
    const col = Math.floor((e.clientX - rect.left + this.ta.scrollLeft - 12) / this.charWidth()) + 1;
    this._hoverT = setTimeout(async () => {
      const lines = this.ta.value.split("\n");
      if (line < 1 || line > lines.length || col < 1 || col > lines[line - 1].length) { this.hideTip(); return; }
      const h = await this.provider?.hover?.(line, col);
      if (!h) { this.hideTip(); return; }
      this.showTip(renderMd(h.contents), { x: e.clientX - this.host.getBoundingClientRect().left + 8, y: e.clientY - this.host.getBoundingClientRect().top + 14 }, "hover");
    }, 350);
  }
  showTip(html, { x, y }, kind) { this.tip.innerHTML = html; this.tipKind = kind; Object.assign(this.tip.style, { left: `${x}px`, top: `${y}px` }); this.tip.classList.remove("o-hidden"); }
  hideTip() { this.tip.classList.add("o-hidden"); this.tipKind = null; }
}

/** Tiny markdown renderer for hover contents (code fences + paragraphs). */
export function renderMd(md) {
  return md.split(/```(?:oumua)?\n([\s\S]*?)```/).map((part, i) => i % 2 ? `<pre class="o-code ed-tipcode">${highlight(part.trimEnd())}</pre>` : part.trim() ? `<p>${esc(part.trim()).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\n/g, "<br>")}</p>` : "").join("");
}

/** Line diff (LCS) used to preview AI-proposed edits. Returns rows of {type: "same"|"add"|"del", text}. */
export function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  const n = x.length, m = y.length;
  if (n * m > 4_000_000) return [...x.map((t) => ({ type: "del", text: t })), ...y.map((t) => ({ type: "add", text: t }))];
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const rows = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { rows.push({ type: "same", text: x[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) rows.push({ type: "del", text: x[i++] });
    else rows.push({ type: "add", text: y[j++] });
  }
  while (i < n) rows.push({ type: "del", text: x[i++] });
  while (j < m) rows.push({ type: "add", text: y[j++] });
  return rows;
}

/** Registers OUMUA with Monaco and wires its providers to the language service client. */
export function registerMonacoLanguage(monaco, ls, currentPath) {
  monaco.languages.register({ id: "oumua", extensions: [".oum"] });
  monaco.languages.setMonarchTokensProvider("oumua", {
    keywords: "let var function return if else while for in break continue true false class interface implements init self import export as match async await fn ai task agent tool test from".split(" "),
    typeKeywords: "Integer Float String Boolean Void Never List Map Set Optional Result Task".split(" "),
    tokenizer: { root: [
      [/--\[/, "comment", "@block"], [/--.*$/, "comment"],
      [/"/, "string", "@string"], [/\b\d[\d_]*(\.\d+)?\b/, "number"],
      [/[A-Z]\w*/, "type.identifier"],
      [/[a-z_]\w*/, { cases: { "@keywords": "keyword", "@typeKeywords": "type", "@default": "identifier" } }],
    ], block: [[/\]--/, "comment", "@pop"], [/./, "comment"]], string: [[/\$\{/, "delimiter", "@interp"], [/\\./, "string.escape"], [/"/, "string", "@pop"], [/[^"\\$]+/, "string"], [/\$/, "string"]], interp: [[/\}/, "delimiter", "@pop"], { include: "root" }] },
  });
  monaco.editor.defineTheme("oumua-dark", { base: "vs-dark", inherit: true, rules: [{ token: "keyword", foreground: "C9A6FF" }, { token: "type", foreground: "7CC4FF" }, { token: "type.identifier", foreground: "7CC4FF" }, { token: "string", foreground: "9FE3B8" }, { token: "number", foreground: "F5C451" }, { token: "comment", foreground: "6E6680", fontStyle: "italic" }], colors: { "editor.background": "#0C0A14", "editor.lineHighlightBackground": "#171224", "editorCursor.foreground": "#A77BFF", "editor.selectionBackground": "#7950D855" } });
  const range = (r) => new monaco.Range(r.line, r.col, r.endLine, r.endCol);
  const kindMap = { function: 1, method: 0, field: 4, variable: 5, class: 6, interface: 7, namespace: 8, keyword: 17, type: 24, constant: 14 };
  monaco.languages.registerHoverProvider("oumua", { provideHover: async (_m, p) => { const h = await ls.call("hover", [currentPath(), p.lineNumber, p.column]); return h && { range: range(h.range), contents: [{ value: h.contents }] }; } });
  monaco.languages.registerCompletionItemProvider("oumua", { triggerCharacters: ["."], provideCompletionItems: async (m, p) => { const w = m.getWordUntilPosition(p); const items = await ls.call("completions", [currentPath(), p.lineNumber, p.column]); return { suggestions: items.map((i) => ({ label: i.label, kind: kindMap[i.kind] ?? 18, detail: i.detail, documentation: i.doc, insertText: i.label, range: new monaco.Range(p.lineNumber, w.startColumn, p.lineNumber, w.endColumn) })) }; } });
  monaco.languages.registerDefinitionProvider("oumua", { provideDefinition: async (_m, p) => { const d = await ls.call("definition", [currentPath(), p.lineNumber, p.column]); return d && { uri: monaco.Uri.parse(`file:///${d.file}`), range: range(d.range) }; } });
  monaco.languages.registerReferenceProvider("oumua", { provideReferences: async (_m, p) => (await ls.call("references", [currentPath(), p.lineNumber, p.column])).map((r) => ({ uri: monaco.Uri.parse(`file:///${r.file}`), range: range(r.range) })) });
  monaco.languages.registerRenameProvider("oumua", { provideRenameEdits: async (_m, p, name) => { const r = await ls.call("rename", [currentPath(), p.lineNumber, p.column, name]); if (r.error) return { edits: [], rejectReason: r.error }; return { edits: Object.entries(r.edits).flatMap(([f, es]) => es.map((e) => ({ resource: monaco.Uri.parse(`file:///${f}`), textEdit: { range: range(e.range), text: e.newText }, versionId: undefined }))) }; } });
  monaco.languages.registerSignatureHelpProvider("oumua", { signatureHelpTriggerCharacters: ["(", ","], provideSignatureHelp: async (_m, p) => { const s = await ls.call("signatureHelp", [currentPath(), p.lineNumber, p.column]); return s && { value: { signatures: [{ label: s.label, documentation: s.doc, parameters: s.params.map((x) => ({ label: x })) }], activeSignature: 0, activeParameter: s.activeParameter }, dispose() {} }; } });
  monaco.languages.registerDocumentFormattingEditProvider("oumua", { provideDocumentFormattingEdits: async (m) => { const r = await ls.call("format", [currentPath()]); return r.ok ? [{ range: m.getFullModelRange(), text: r.text }] : []; } });
}
