// OUMUA language service: editor intelligence built on the real parser and checker.
// Platform-independent (runs in Node and in a browser Web Worker). Positions are 1-based line/column.
import type * as A from "../ast.js";
import { Checker, IdentRef, LocalSym, GlobalSym, MemberTarget, ModuleInfo, CallTarget, NamespaceSym } from "../checker.js";
import { analyze, AnalysisResult, normalizePath } from "../compiler.js";
import type { Span } from "../diagnostics.js";
import { format } from "../formatter.js";
import { KEYWORDS } from "../lexer.js";
import { ClassSym, FieldSym, FuncSym, IfaceSym, prune, Type, typeToString } from "../types.js";

export interface Range { line: number; col: number; endLine: number; endCol: number }
export interface Location { file: string; range: Range }
export interface LsDiagnostic { code: string; message: string; hint?: string; severity: "error" | "warning"; range: Range }
export interface CompletionItem { label: string; kind: "function" | "method" | "field" | "variable" | "class" | "interface" | "namespace" | "keyword" | "type" | "constant"; detail?: string; doc?: string }
export interface SignatureHelp { label: string; params: string[]; activeParameter: number; doc?: string }
export interface DocSymbol { name: string; kind: string; range: Range; children?: DocSymbol[] }

type Sym = LocalSym | GlobalSym | FuncSym | ClassSym | IfaceSym | FieldSym | NamespaceSym;
interface Occ { file: string; offset: number; length: number; line: number; col: number; sym: Sym; def: boolean }
interface ExprAt { file: string; offset: number; length: number; ty: Type }
interface Scoped { sym: LocalSym; file: string; defOffset: number; scopeStart: number; scopeEnd: number }

const STD = "<std>";
const BUILTIN_TYPES = ["Integer", "Float", "String", "Boolean", "Void", "Never", "List", "Map", "Set", "Optional", "Result", "Task"];
const CONTEXTUAL = ["ai", "task", "agent", "tool", "test", "from"];

export class LanguageService {
  private files = new Map<string, string>();
  private result?: AnalysisResult;
  private occs: Occ[] = [];
  private exprs: ExprAt[] = [];
  private scoped: Scoped[] = [];
  private dirty = true;

  constructor(files: Record<string, string> = {}, private entry = "src/main.oum") {
    for (const [p, c] of Object.entries(files)) this.files.set(clean(p), c);
  }

  setFile(path: string, content: string) { this.files.set(clean(path), content); this.dirty = true; }
  deleteFile(path: string) { this.files.delete(clean(path)); this.dirty = true; }
  getFile(path: string) { return this.files.get(clean(path)); }
  setEntry(entry: string) { this.entry = clean(entry); this.dirty = true; }

  // ---------------------------------------------------------------- analysis
  private analyzeTexts(files: Map<string, string>): AnalysisResult {
    const oum = [...files.keys()].filter((p) => p.endsWith(".oum"));
    const entry = files.has(this.entry) ? this.entry : oum[0];
    if (!entry) return { diagnostics: [], sources: new Map() };
    return analyze({
      entry: "/" + entry, extraEntries: oum.filter((p) => p !== entry && !p.startsWith("oumua_modules/")).map((p) => "/" + p),
      io: { readFile: (p) => files.get(normalizePath(p).replace(/^\//, "")) }, root: "/", testMode: true, packageRoot: "/",
    });
  }

  private ensure() {
    if (!this.dirty && this.result) return;
    this.result = this.analyzeTexts(this.files);
    // Diagnostics always come from the real text. For navigation and completion, recover from syntax
    // errors by blanking the offending lines (line numbers are preserved) and re-analysing.
    let usable = this.result;
    const blanked = new Map(this.files);
    for (let attempt = 0; attempt < 4 && !usable.modules; attempt++) {
      const lines = new Map<string, Set<number>>();
      for (const d of usable.diagnostics) {
        if (d.span.file === STD) continue;
        const set = lines.get(d.span.file) ?? lines.set(d.span.file, new Set()).get(d.span.file)!;
        set.add(d.span.line);
        set.add(d.span.line - 1 - attempt); // errors at end of input point past the broken line
      }
      if (!lines.size) break;
      for (const [file, ls] of lines) {
        const text = blanked.get(file);
        if (text === undefined) continue;
        blanked.set(file, text.split("\n").map((l, i) => (ls.has(i + 1) ? " ".repeat(l.length) : l)).join("\n"));
      }
      usable = this.analyzeTexts(blanked);
    }
    if (usable.modules) {
      this.good = usable;
      this.occs = []; this.exprs = []; this.scoped = [];
      for (const m of usable.modules) if (!m.isStd) this.index(m, usable.checker!);
    }
    this.dirty = false;
  }
  private good?: AnalysisResult;

  diagnostics(): Record<string, LsDiagnostic[]> {
    this.ensure();
    const out: Record<string, LsDiagnostic[]> = {};
    for (const p of this.files.keys()) if (p.endsWith(".oum")) out[p] = [];
    for (const d of this.result!.diagnostics) {
      if (d.span.file === STD) continue;
      (out[d.span.file] ??= []).push({ code: d.code, message: d.message, hint: d.hint, severity: d.severity, range: rangeOf(d.span) });
    }
    return out;
  }

  // ---------------------------------------------------------------- indexing
  private index(m: ModuleInfo, checker: Checker) {
    const file = m.file;
    const add = (sym: Sym | undefined, span: Span, name: string, def: boolean, atEnd = true) => {
      if (!sym || !span || span.line <= 0 || span.file !== file) return;
      const offset = atEnd ? span.offset + span.length - name.length : span.offset;
      const col = atEnd ? span.col + span.length - name.length : span.col;
      this.occs.push({ file, offset, length: name.length, line: span.line, col, sym, def });
    };
    const typeRef = (t: A.TypeNode | undefined) => {
      if (!t) return;
      if (t.kind === "named") {
        const b = m.scope.lookup(t.name);
        if (b && (b.kind === "class" || b.kind === "iface")) add(b, t.span, t.name, false, false);
        t.args.forEach(typeRef);
      } else if (t.kind === "optional") typeRef(t.inner);
      else { t.params.forEach(typeRef); typeRef(t.ret); }
    };
    const scopeOf = (sym: LocalSym | undefined, defSpan: Span, block: { offset: number; end: number }) => {
      if (sym && !sym.name.startsWith("<")) this.scoped.push({ sym, file, defOffset: defSpan.offset + defSpan.length - sym.name.length, scopeStart: block.offset, scopeEnd: block.end });
    };
    const blockRange = (b: A.Block | undefined, fallback: { offset: number; end: number }) => (b ? { offset: b.span.offset, end: b.span.offset + b.span.length } : fallback);

    const visitFn = (f: A.FunctionDecl, outer: { offset: number; end: number }) => {
      add(f.sym as FuncSym, f.span, f.name, true);
      f.params.forEach((p) => typeRef(p.type));
      typeRef(f.ret);
      const body = blockRange(f.body, outer);
      const psyms = (f as A.FunctionDecl & { paramSyms?: LocalSym[] }).paramSyms ?? [];
      f.params.forEach((p, i) => { add(psyms[i], p.span, p.name, true); scopeOf(psyms[i], p.span, body); });
      if (f.body) visitBlock(f.body);
    };
    const visitBlock = (b: A.Block) => { const r = { offset: b.span.offset, end: b.span.offset + b.span.length }; for (const s of b.stmts) visitStmt(s, r); };
    const visitStmt = (s: A.Stmt, scope: { offset: number; end: number }) => {
      switch (s.kind) {
        case "let": {
          typeRef(s.type);
          visitExpr(s.init, scope);
          const sym = s.sym as LocalSym | GlobalSym | undefined;
          add(sym, s.span, s.name, true);
          if (sym?.kind === "local") scopeOf(sym, s.span, scope);
          break;
        }
        case "expr": visitExpr(s.expr, scope); break;
        case "return": if (s.value) visitExpr(s.value, scope); break;
        case "if": visitExpr(s.cond, scope); visitBlock(s.then); if (s.else) s.else.kind === "if" ? visitStmt(s.else, scope) : visitBlock(s.else); break;
        case "while": visitExpr(s.cond, scope); visitBlock(s.body); break;
        case "for": visitExpr(s.iterable, scope); add(s.sym as LocalSym, s.span, s.name, true); scopeOf(s.sym as LocalSym, s.span, blockRange(s.body, scope)); visitBlock(s.body); break;
        case "assign": visitExpr(s.target, scope); visitExpr(s.value, scope); break;
        case "block": visitBlock(s); break;
      }
    };
    const visitPattern = (p: A.Pattern, scope: { offset: number; end: number }) => {
      if (p.kind === "bind") { add(p.sym as LocalSym, p.span, p.name, true); scopeOf(p.sym as LocalSym, p.span, scope); }
      else if (p.kind === "variant") visitPattern(p.inner, scope);
    };
    const visitExpr = (e: A.Expr, scope: { offset: number; end: number }) => {
      if (e.ty && e.span.file === file && e.span.line > 0) this.exprs.push({ file, offset: e.span.offset, length: e.span.length, ty: e.ty });
      switch (e.kind) {
        case "ident": {
          const ref = e.ref as IdentRef | undefined;
          if (ref && ref.kind !== "none") add(ref.sym, e.span, e.name, false);
          break;
        }
        case "template": for (const p of e.parts) if (typeof p !== "string") visitExpr(p, scope); break;
        case "list": case "set": e.items.forEach((x) => visitExpr(x, scope)); break;
        case "map": e.entries.forEach((en) => { visitExpr(en.key, scope); visitExpr(en.value, scope); }); break;
        case "unary": visitExpr(e.operand, scope); break;
        case "binary": visitExpr(e.left, scope); visitExpr(e.right, scope); break;
        case "call": {
          const t = e.target as CallTarget | undefined;
          if (e.callee.kind === "ident" && t && (t.kind === "fn" || t.kind === "construct")) {
            add(t.kind === "fn" ? t.sym : t.cls, e.callee.span, e.callee.name, false);
            e.callee.typeArgs?.forEach(typeRef);
          } else if (e.callee.kind === "member" && t && (t.kind === "method" || t.kind === "fn")) {
            visitExpr(e.callee.object, scope);
            add(t.sym, e.callee.span, e.callee.name, false);
            const obj = e.callee.object;
            const ns = obj.kind === "ident" ? m.scope.lookup((obj as A.Ident).name) : undefined;
            if (ns?.kind === "namespace") add(ns, obj.span, (obj as A.Ident).name, false);
          } else visitExpr(e.callee, scope);
          e.args.forEach((a) => visitExpr(a, scope));
          break;
        }
        case "member": {
          visitExpr(e.object, scope);
          const t = e.target as MemberTarget | undefined;
          if (t?.kind === "field") add(t.cls.fields[t.index], e.span, e.name, false);
          else if (t?.kind === "global") add(t.sym, e.span, e.name, false);
          break;
        }
        case "index": visitExpr(e.object, scope); visitExpr(e.index, scope); break;
        case "lambda": {
          const info = e.info as { params: LocalSym[] } | undefined;
          const body = e.body.kind === "block" ? blockRange(e.body, scope) : { offset: e.body.span.offset, end: e.body.span.offset + e.body.span.length };
          e.params.forEach((p, i) => { typeRef(p.type); add(info?.params[i], p.span, p.name, true); scopeOf(info?.params[i], p.span, body); });
          typeRef(e.ret);
          e.body.kind === "block" ? visitBlock(e.body) : visitExpr(e.body as A.Expr, scope);
          break;
        }
        case "match": {
          visitExpr(e.subject, scope);
          for (const arm of e.arms) {
            const armScope = { offset: arm.span.offset, end: arm.body.span.offset + arm.body.span.length };
            visitPattern(arm.pattern, armScope);
            arm.body.kind === "block" ? visitBlock(arm.body) : visitExpr(arm.body as A.Expr, armScope);
          }
          break;
        }
        case "range": visitExpr(e.lo, scope); visitExpr(e.hi, scope); break;
        case "await": case "try": visitExpr(e.operand, scope); break;
      }
    };

    const fileScope = { offset: 0, end: Number.MAX_SAFE_INTEGER };
    for (const item of m.program.items) {
      switch (item.kind) {
        case "function": visitFn(item, fileScope); break;
        case "class": {
          const cls = m.scope.map.get(item.name) as ClassSym | undefined;
          add(cls, item.span, item.name, true);
          item.implements.forEach(typeRef);
          for (const f of item.fields) { add(cls?.fields.find((x) => x.name === f.name), f.span, f.name, true); typeRef(f.type); if (f.init) visitExpr(f.init, fileScope); }
          if (item.init && item.init.span !== item.span) visitFn({ ...item.init, sym: undefined }, fileScope);
          else if (item.init) { /* synthesized memberwise init: nothing user-written to index */ }
          for (const md of item.methods) visitFn(md, fileScope);
          break;
        }
        case "interface": add(m.scope.map.get(item.name) as IfaceSym, item.span, item.name, true); for (const md of item.methods) { md.params.forEach((p) => typeRef(p.type)); typeRef(md.ret); } break;
        case "ai": {
          add(item.sym as FuncSym, item.span, item.name, true);
          item.params.forEach((p) => typeRef(p.type));
          typeRef(item.ret);
          const sym = item.sym as FuncSym;
          const ctx = sym?.ctx as { locals: LocalSym[] } | undefined;
          item.params.forEach((p, i) => { const ls = ctx?.locals[i]; add(ls, p.span, p.name, true); scopeOf(ls, p.span, { offset: item.span.offset, end: item.span.offset + 100_000 }); });
          for (const f of item.fields) {
            if ((f.name === "tools" || f.name === "approve") && f.value.kind === "list") {
              for (const it of f.value.items) {
                const b = it.kind === "ident" ? m.scope.lookup(it.name) : undefined;
                if (b?.kind === "func") add(b, it.span, (it as A.Ident).name, false);
              }
            } else visitExpr(f.value, fileScope);
          }
          break;
        }
        case "import": {
          const target = (this.good ?? this.result)!.modules?.find((x) => x.id === m.imports.get(item.path));
          for (const n of item.names) add(target?.exports.get(n.name) as Sym | undefined, n.span, n.name, false, false);
          break;
        }
        case "test": visitBlock(item.body); break;
        case "extend": case "namespace": break;
        default: visitStmt(item as A.Stmt, fileScope);
      }
    }
    void checker;
  }

  // ---------------------------------------------------------------- queries
  private offsetOf(file: string, line: number, col: number): number {
    const text = this.files.get(clean(file)) ?? "";
    let off = 0, l = 1;
    while (l < line && off < text.length) { const nl = text.indexOf("\n", off); if (nl < 0) return text.length; off = nl + 1; l++; }
    return off + col - 1;
  }

  private occAt(file: string, line: number, col: number): Occ | undefined {
    this.ensure();
    const off = this.offsetOf(file, line, col);
    const f = clean(file);
    return this.occs.filter((o) => o.file === f && off >= o.offset && off <= o.offset + o.length).sort((a, b) => a.length - b.length)[0];
  }

  private defOf(sym: Sym): Location | null {
    const d = this.occs.find((o) => o.sym === sym && o.def);
    if (d) return { file: d.file, range: { line: d.line, col: d.col, endLine: d.line, endCol: d.col + d.length } };
    return null;
  }

  hover(file: string, line: number, col: number): { contents: string; range: Range } | null {
    const o = this.occAt(file, line, col);
    if (o) return { contents: describeSym(o.sym), range: { line: o.line, col: o.col, endLine: o.line, endCol: o.col + o.length } };
    const off = this.offsetOf(file, line, col);
    const e = this.exprs.filter((x) => x.file === clean(file) && off >= x.offset && off < x.offset + x.length).sort((a, b) => a.length - b.length)[0];
    if (!e) return null;
    const text = this.files.get(clean(file)) ?? "";
    const pos = lineColOf(text, e.offset);
    return { contents: "```oumua\n" + typeToString(e.ty) + "\n```", range: { ...pos, endLine: pos.line, endCol: pos.col + Math.min(e.length, 200) } };
  }

  definition(file: string, line: number, col: number): Location | null {
    const o = this.occAt(file, line, col);
    return o ? this.defOf(o.sym) : null;
  }

  references(file: string, line: number, col: number, includeDeclaration = true): Location[] {
    const o = this.occAt(file, line, col);
    if (!o) return [];
    return this.occs.filter((x) => x.sym === o.sym && (includeDeclaration || !x.def))
      .sort((a, b) => (a.file === b.file ? a.offset - b.offset : a.file < b.file ? -1 : 1))
      .map((x) => ({ file: x.file, range: { line: x.line, col: x.col, endLine: x.line, endCol: x.col + x.length } }));
  }

  rename(file: string, line: number, col: number, newName: string): { edits: Record<string, { range: Range; newText: string }[]> } | { error: string } {
    const o = this.occAt(file, line, col);
    if (!o) return { error: "nothing to rename here" };
    if (!/^[A-Za-z_]\w*$/.test(newName) || KEYWORDS.has(newName)) return { error: `'${newName}' is not a valid name` };
    if (!this.occs.some((x) => x.sym === o.sym && x.def)) return { error: "standard library symbols cannot be renamed" };
    const edits: Record<string, { range: Range; newText: string }[]> = {};
    for (const loc of this.references(file, line, col)) (edits[loc.file] ??= []).push({ range: loc.range, newText: newName });
    return { edits };
  }

  completions(file: string, line: number, col: number): CompletionItem[] {
    this.ensure();
    const f = clean(file);
    const text = this.files.get(f) ?? "";
    const off = this.offsetOf(f, line, col);
    let wordStart = off;
    while (wordStart > 0 && /\w/.test(text[wordStart - 1])) wordStart--;
    const prefix = text.slice(wordStart, off);
    const items = text[wordStart - 1] === "." ? this.memberCompletions(f, text, wordStart - 1, off) : this.scopeCompletions(f, wordStart);
    const p = prefix.toLowerCase();
    return items.filter((i) => i.label.toLowerCase().startsWith(p) && !i.label.startsWith("<"))
      .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  }

  /** Type of the expression ending right before `dot`, computed on a copy of the text with `dot..cut` removed. */
  private typeBefore(f: string, text: string, dot: number, cut: number): { ty?: Type; ns?: NamespaceSym } {
    const objStart = scanExprStart(text, dot);
    if (objStart === dot) return {};
    const objText = text.slice(objStart, dot);
    const modified = text.slice(0, dot) + text.slice(cut);
    const files = new Map(this.files);
    files.set(f, modified);
    const res = this.analyzeTexts(files);
    const mod = res.modules?.find((m) => m.file === f);
    if (/^[A-Za-z_]\w*$/.test(objText)) {
      const b = mod?.scope.lookup(objText);
      if (b?.kind === "namespace") return { ns: b };
    }
    let best: Type | undefined, bestLen = -1;
    const visit = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const n = node as { span?: Span; ty?: Type; kind?: string };
      if (n.span && n.ty && n.span.file === f && n.span.offset === objStart && n.span.offset + n.span.length === dot && n.span.length > bestLen) { best = n.ty; bestLen = n.span.length; }
      for (const [k, v] of Object.entries(node)) if (!["ty", "sym", "ref", "target", "info", "hidden", "config", "span", "paramSyms", "reflect", "operandType", "opType"].includes(k)) visit(v);
    };
    if (mod) visit(mod.program.items);
    this.lastAnalysisForMembers = res;
    return { ty: best };
  }
  private lastAnalysisForMembers?: AnalysisResult;

  private memberCompletions(f: string, text: string, dot: number, off: number): CompletionItem[] {
    const { ty, ns } = this.typeBefore(f, text, dot, off);
    if (ns) return [...ns.members.values()].map((m) => m.kind === "func" ? fnItem(m, "function") : { label: m.name, kind: "constant" as const, detail: `${m.name}: ${typeToString(m.type)}` });
    if (!ty) return [];
    return membersOf(ty, this.lastAnalysisForMembers?.checker ?? this.good!.checker!);
  }

  private scopeCompletions(f: string, at: number): CompletionItem[] {
    const out = new Map<string, CompletionItem>();
    const put = (i: CompletionItem) => { if (!out.has(i.label)) out.set(i.label, i); };
    // locals visible at the cursor
    for (const s of this.scoped) {
      if (s.file === f && s.defOffset < at && at >= s.scopeStart && at <= s.scopeEnd) put({ label: s.sym.name, kind: "variable", detail: `${s.sym.mutable ? "var" : "let"} ${s.sym.name}: ${typeToString(s.sym.type)}` });
    }
    const mod = this.good?.modules?.find((m) => m.file === f);
    for (let scope = mod?.scope; scope; scope = scope.parent) {
      for (const [name, b] of scope.map) {
        if (name.startsWith("<")) continue;
        switch (b.kind) {
          case "func": put(fnItem(b, "function")); break;
          case "class": put({ label: name, kind: "class", detail: `class ${name}${tparams(b.typeParams)}`, doc: undefined }); break;
          case "iface": put({ label: name, kind: "interface", detail: `interface ${name}` }); break;
          case "namespace": put({ label: name, kind: "namespace", detail: `namespace ${name}` }); break;
          case "global": put({ label: name, kind: "variable", detail: `${b.mutable ? "var" : "let"} ${name}: ${typeToString(b.type)}` }); break;
          case "local": break;
        }
      }
    }
    for (const t of BUILTIN_TYPES) put({ label: t, kind: "type" });
    for (const v of ["Some", "None", "Ok", "Err"]) put({ label: v, kind: "constant" });
    for (const k of [...KEYWORDS, ...CONTEXTUAL]) put({ label: k, kind: "keyword" });
    return [...out.values()];
  }

  signatureHelp(file: string, line: number, col: number): SignatureHelp | null {
    this.ensure();
    const f = clean(file);
    const text = this.files.get(f) ?? "";
    const off = this.offsetOf(f, line, col);
    // find the unmatched '(' before the cursor and count top-level commas
    let depth = 0, commas = 0, i = off - 1, inStr = false;
    for (; i >= 0; i--) {
      const c = text[i];
      if (c === "\n" && depth === 0 && !inStr && text.slice(i + 1, off).trim() === "") continue;
      if (c === '"' && text[i - 1] !== "\\") inStr = !inStr;
      if (inStr) continue;
      if (c === ")" || c === "]" || c === "}") depth++;
      else if (c === "(" || c === "[" || c === "{") { if (depth === 0) { if (c === "(") break; return null; } depth--; }
      else if (c === "," && depth === 0) commas++;
    }
    if (i < 0) return null;
    let nameEnd = i;
    let nameStart = nameEnd;
    while (nameStart > 0 && /\w/.test(text[nameStart - 1])) nameStart--;
    const name = text.slice(nameStart, nameEnd);
    if (!name) return null;
    let fn: FuncSym | undefined;
    let cls: ClassSym | undefined;
    if (text[nameStart - 1] === ".") {
      const { ty, ns } = this.typeBefore(f, text, nameStart - 1, off);
      if (ns) { const m = ns.members.get(name); if (m?.kind === "func") fn = m; }
      else if (ty) fn = findMethod(ty, name, this.lastAnalysisForMembers?.checker ?? this.good!.checker!);
    } else {
      const mod = this.good?.modules?.find((m) => m.file === f);
      const b = mod?.scope.lookup(name);
      if (b?.kind === "func") fn = b;
      if (b?.kind === "class") { cls = b; fn = b.init; }
    }
    if (!fn) return null;
    const params = fn.paramNames.map((n, k) => `${n}: ${typeToString(fn!.params[k])}`);
    const head = cls ? cls.name : fn.name;
    const ret = cls ? "" : ` -> ${retString(fn)}`;
    return { label: `${head}(${params.join(", ")})${ret}`, params, activeParameter: Math.min(commas, Math.max(0, params.length - 1)), doc: fn.decl?.doc };
  }

  symbols(file: string): DocSymbol[] {
    this.ensure();
    const f = clean(file);
    const mod = this.good?.modules?.find((m) => m.file === f);
    if (!mod) return [];
    const r = (s: Span): Range => rangeOf(s);
    const out: DocSymbol[] = [];
    for (const it of mod.program.items) {
      switch (it.kind) {
        case "function": out.push({ name: it.name, kind: it.isTool ? "tool" : "function", range: r(it.span) }); break;
        case "class": out.push({ name: it.name, kind: "class", range: r(it.span), children: [...it.fields.map((x) => ({ name: x.name, kind: "field", range: r(x.span) })), ...it.methods.map((x) => ({ name: x.name, kind: "method", range: r(x.span) }))] }); break;
        case "interface": out.push({ name: it.name, kind: "interface", range: r(it.span) }); break;
        case "ai": out.push({ name: it.name, kind: `ai ${it.aiKind}`, range: r(it.span) }); break;
        case "test": out.push({ name: it.name, kind: "test", range: r(it.span) }); break;
        case "let": out.push({ name: it.name, kind: it.mutable ? "variable" : "constant", range: r(it.span) }); break;
      }
    }
    return out;
  }

  format(file: string): { ok: true; text: string } | { ok: false; errors: string[] } {
    const text = this.files.get(clean(file));
    if (text === undefined) return { ok: false, errors: ["no such file"] };
    const r = format(text, file);
    return r.ok ? { ok: true, text: r.output } : { ok: false, errors: r.errors };
  }
}

// ---------------------------------------------------------------- helpers
function clean(p: string) { return normalizePath("/" + p).replace(/^\//, ""); }
function rangeOf(s: Span): Range { return { line: s.line, col: s.col, endLine: s.line, endCol: s.col + Math.max(1, s.length) }; }
function lineColOf(text: string, off: number) { const before = text.slice(0, off); const line = before.split("\n").length; return { line, col: off - before.lastIndexOf("\n") }; }
function tparams(ps: { name: string }[]) { return ps.length ? `<${ps.map((p) => p.name).join(", ")}>` : ""; }
function retString(f: FuncSym) {
  const r = f.aiOutput ? typeToString(f.ret) : typeToString(f.ret);
  return f.isAsync ? `Task<${r}>` : r;
}
function fnSignature(f: FuncSym, kw = "function"): string {
  const params = f.paramNames.map((n, i) => `${n}: ${typeToString(f.params[i])}`).join(", ");
  if (f.aiDecl) return `ai ${f.aiDecl.aiKind} ${f.name}(${params}) -> ${typeToString(f.aiOutput!)}\n// returns Task<Result<${typeToString(f.aiOutput!)}, AiError>>`;
  const prefix = f.decl?.isTool ? "tool " : f.isAsync ? "async " : f.native ? "native " : "";
  return `${prefix}${kw} ${f.name}${tparams(f.typeParams)}(${params})${typeToString(f.ret) === "Void" ? "" : ` -> ${typeToString(f.ret)}`}`;
}
function fnItem(f: FuncSym, kind: "function" | "method"): CompletionItem {
  return { label: f.name, kind, detail: fnSignature(f, kind === "method" ? "function" : "function"), doc: f.decl?.doc };
}
function describeSym(sym: Sym): string {
  const code = (x: string) => "```oumua\n" + x + "\n```";
  if (!("kind" in sym)) { const f = sym as FieldSym; return code(`${f.mutable ? "var" : "let"} ${f.name}: ${typeToString(f.type)}`); }
  const s = sym;
  switch (s.kind) {
    case "local": return code(`${s.mutable ? "var" : "let"} ${s.name}: ${typeToString(s.type)}`);
    case "global": return code(`${s.mutable ? "var" : "let"} ${s.name}: ${typeToString(s.type)}`);
    case "func": return code((s.owner ? `${s.owner.name}.` : "") + fnSignature(s).replace(/^(tool |async |native )?function /, "$1function ")) + (s.decl?.doc ? `\n\n${s.decl.doc}` : "");
    case "class": return code(`class ${s.name}${tparams(s.typeParams)}${s.implements.length ? ` implements ${s.implements.map(typeToString).join(", ")}` : ""}`) + `\n\nfields: ${s.fields.map((f) => `${f.name}: ${typeToString(f.type)}`).join(", ") || "none"}`;
    case "iface": return code(`interface ${s.name}${tparams(s.typeParams)}`) + `\n\nmethods: ${[...s.methods.keys()].join(", ")}`;
    case "namespace": return code(`namespace ${s.name}`);
  }
}
function rank(i: CompletionItem): number {
  return { variable: 0, field: 0, method: 1, function: 2, constant: 3, class: 4, interface: 4, namespace: 5, type: 6, keyword: 7 }[i.kind];
}
function membersOf(t: Type, checker: Checker): CompletionItem[] {
  t = prune(t);
  if (t.k === "class") return [
    ...t.sym.fields.map((f) => ({ label: f.name, kind: "field" as const, detail: `${f.mutable ? "var" : "let"} ${f.name}: ${typeToString(f.type)}` })),
    ...[...t.sym.methods.values()].map((m) => fnItem(m, "method")),
  ];
  if (t.k === "iface") return [...t.sym.methods.values()].map((m) => ({ label: m.name, kind: "method" as const, detail: `function ${m.name}(${m.paramNames.map((n, i) => `${n}: ${typeToString(m.params[i])}`).join(", ")}) -> ${typeToString(m.ret)}` }));
  if (t.k === "param" && t.bound) return membersOf(t.bound, checker);
  const key = t.k === "prim" ? t.name : ({ list: "List", map: "Map", set: "Set", optional: "Optional", result: "Result", task: "Task" } as Record<string, string>)[t.k];
  return [...(checker.extensions.get(key ?? "")?.values() ?? [])].map((m) => fnItem(m, "method"));
}
function findMethod(t: Type, name: string, checker: Checker): FuncSym | undefined {
  t = prune(t);
  if (t.k === "class") return t.sym.methods.get(name);
  const key = t.k === "prim" ? t.name : ({ list: "List", map: "Map", set: "Set", optional: "Optional", result: "Result", task: "Task" } as Record<string, string>)[t.k];
  return checker.extensions.get(key ?? "")?.get(name);
}
/** Start offset of the postfix expression ending at `end` (identifiers, dots, balanced () and []). */
function scanExprStart(text: string, end: number): number {
  let i = end;
  for (;;) {
    while (i > 0 && /\s/.test(text[i - 1]) && false) i--;
    const c = text[i - 1];
    if (c === ")" || c === "]") {
      const open = c === ")" ? "(" : "[";
      let depth = 0;
      while (i > 0) { i--; if (text[i] === c) depth++; else if (text[i] === open) { depth--; if (depth === 0) break; } }
      continue;
    }
    if (c && /\w/.test(c)) { while (i > 0 && /\w/.test(text[i - 1])) i--; if (text[i - 1] === ".") { i--; continue; } break; }
    if (c === '"') { i--; while (i > 0 && text[i - 1] !== '"') i--; i--; break; }
    break;
  }
  return Math.max(0, i);
}
