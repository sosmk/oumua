// OUMUA IR: a typed, label-based stack IR produced from the checked AST.
// The IR is target-independent; `bytecode.ts` assembles it into the .oumb format.
import * as A from "./ast.js";
import { AiConfig, CallTarget, Checker, FnContext, GlobalSym, IdentRef, IndexTarget, LambdaInfo, LocalSym, MemberTarget, ModuleInfo } from "./checker.js";
import { ClassSym, FuncSym, Type, isPrim, prune } from "./types.js";
import { describeType, isDescError } from "./describe.js";

export type Op =
  | "CONST" | "NIL" | "TRUE" | "FALSE" | "POP" | "DUP" | "DUP2"
  | "LOAD_LOCAL" | "STORE_LOCAL" | "LOAD_GLOBAL" | "STORE_GLOBAL"
  | "BOX" | "LOAD_CELL" | "STORE_CELL" | "LOAD_UPVAL" | "STORE_UPVAL"
  | "ADD_I" | "SUB_I" | "MUL_I" | "DIV_I" | "MOD_I" | "NEG_I"
  | "ADD_F" | "SUB_F" | "MUL_F" | "DIV_F" | "MOD_F" | "NEG_F"
  | "CONCAT" | "EQ" | "NE" | "LT" | "LE" | "GT" | "GE" | "NOT"
  | "JUMP" | "JUMP_IF_FALSE" | "JUMP_IF_TRUE"
  | "CALL" | "CALL_NATIVE" | "CALL_CLOSURE" | "CALL_METHOD" | "RETURN" | "CLOSURE"
  | "NEW_LIST" | "NEW_MAP" | "NEW_SET" | "INDEX_GET" | "INDEX_SET"
  | "NEW_OBJECT" | "GET_FIELD" | "SET_FIELD"
  | "SOME" | "NONE" | "OK" | "ERR" | "IS_SOME" | "IS_OK" | "UNWRAP"
  | "STRINGIFY" | "ITER_ARRAY" | "LEN" | "ARRAY_GET" | "AWAIT"
  | "LABEL" | "DBG_START" | "DBG_END";

export class Label { constructor(public id: number) {} }
/** A source-level local variable, used for debug info (scopes are bounded by DBG_START/DBG_END markers). */
export class DebugVar { constructor(public name: string, public slot: number) {} }

/** What an AI task or agent is given. Tools are named by function number, which is only known once the program is assembled. */
export class AiSpec {
  constructor(public spec: Record<string, unknown> & { tools: { fn: IRFunction }[] }) {}
  json(idOf: (f: IRFunction) => number): string { return JSON.stringify({ ...this.spec, tools: this.spec.tools.map((t) => ({ ...t, fn: idOf(t.fn) })) }); }
}

export type Operand = AiSpec | number | bigint | string | Label | DebugVar | IRFunction | ClassSym | { kind: number; index: number }[];

export interface IRInstr { op: Op; args: Operand[]; line: number }

export class IRFunction {
  code: IRInstr[] = [];
  arity = 0;
  nlocals = 0;
  isAsync = false;
  /** names of captured variables, by upvalue index (debug info) */
  upvals: string[] = [];
  constructor(public id: number, public name: string, public file: string) {}
}

export interface IRProgram {
  functions: IRFunction[];
  classes: ClassSym[];
  classMethods: Map<ClassSym, Map<string, IRFunction>>;
  classInits: Map<ClassSym, IRFunction>;
  globals: string[];
  entry: IRFunction;
  tests: { name: string; file: string; fn: IRFunction }[];
}

interface LoopLabels { brk: Label; cont: Label }

export class Lowerer {
  private fns: IRFunction[] = [];
  private fnMap = new Map<object, IRFunction>();
  private labelId = 0;
  private cur!: IRFunction;
  private ctx!: FnContext;
  private line = 0;
  private loops: LoopLabels[] = [];
  private file = "";
  private scopes: DebugVar[][] = [];
  private dbgVars = new Map<LocalSym, DebugVar>();

  constructor(private checker: Checker) {}

  private dbgVar(sym: LocalSym): DebugVar | undefined {
    if (sym.name.startsWith("<")) return undefined;
    let v = this.dbgVars.get(sym);
    if (!v) { v = new DebugVar(sym.name, sym.slot); this.dbgVars.set(sym, v); }
    return v;
  }
  private declare(sym: LocalSym) {
    const v = this.dbgVar(sym);
    if (!v) return;
    this.emit("DBG_START", v);
    const top = this.scopes[this.scopes.length - 1];
    if (top && !top.includes(v)) top.push(v);
  }
  private pushScope() { this.scopes.push([]); }
  private popScope() { for (const v of this.scopes.pop() ?? []) this.emit("DBG_END", v); }

  lower(modules: ModuleInfo[]): IRProgram {
    const classMethods = new Map<ClassSym, Map<string, IRFunction>>();
    const classInits = new Map<ClassSym, IRFunction>();
    const inits: IRFunction[] = [];
    const tests: IRProgram["tests"] = [];

    for (const m of modules) {
      this.file = m.file;
      // Module initialiser.
      const init = this.newFn(m, `<init ${m.file}>`);
      inits.push(init);
      this.begin(init, m.initCtx);
      for (const ni of m.namespaceInits) {
        this.line = ni.init.span.line;
        this.expr(ni.init);
        this.emit("STORE_GLOBAL", ni.sym.slot);
      }
      for (const s of m.topLevel) this.stmt(s);
      this.emit("NIL"); this.emit("RETURN");
      this.end();

      for (const sym of m.functions) if (!sym.native) this.lowerFunction(sym);
      for (const cls of m.classes) {
        classInits.set(cls, this.lowerFunction(cls.init!, cls));
        const table = new Map<string, IRFunction>();
        for (const [name, ms] of cls.methods) table.set(name, this.lowerFunction(ms));
        classMethods.set(cls, table);
      }
      for (const t of m.tests) {
        const fn = this.newFn(t, `test "${t.name}"`);
        this.begin(fn, t.ctx);
        this.block(t.decl.body);
        this.emit("NIL"); this.emit("RETURN");
        this.end();
        tests.push({ name: t.name, file: m.file, fn });
      }
    }

    const entry = this.newFn({}, "<main>");
    this.file = modules[modules.length - 1]?.file ?? "";
    entry.file = this.file;
    this.cur = entry;
    this.line = 0; // the synthetic entry has no source line
    for (const init of inits) { this.emit("CALL", init, 0); this.emit("POP"); }
    this.emit("NIL"); this.emit("RETURN");

    for (const f of this.fns) peephole(f);
    return {
      functions: this.fns, classes: this.checker.allClasses, classMethods, classInits,
      globals: this.checker.globals.map((g) => g.name), entry, tests,
    };
  }

  // ---------- function management ----------
  private newFn(key: object, name: string): IRFunction {
    const fn = new IRFunction(this.fns.length, name, this.file);
    this.fns.push(fn);
    this.fnMap.set(key, fn);
    return fn;
  }

  private fnFor(sym: FuncSym): IRFunction {
    let fn = this.fnMap.get(sym);
    if (!fn) {
      fn = new IRFunction(this.fns.length, sym.qualified, this.checker.modules[sym.moduleId]?.file ?? "");
      this.fns.push(fn);
      this.fnMap.set(sym, fn);
    }
    return fn;
  }

  private begin(fn: IRFunction, ctx: FnContext) {
    this.cur = fn;
    this.ctx = ctx;
    this.loops = [];
    this.scopes = [];
  }
  private end() { this.cur.nlocals = this.ctx.locals.length; }

  private desc(t: Type): unknown {
    const d = describeType(t, { classIndex: (c) => this.checker.allClasses.indexOf(c) });
    if (isDescError(d)) throw new Error(`internal: ${d.error}`);
    return d;
  }

  /** `ai task`/`ai agent`: an async function that hands a static spec plus runtime values to the AI runtime. */
  private lowerAi(sym: FuncSym): IRFunction {
    const fn = this.fnFor(sym);
    const d = sym.aiDecl!;
    const cfg = d.config as AiConfig;
    const ctx = sym.ctx as FnContext;
    const saved = { cur: this.cur, ctx: this.ctx, loops: this.loops, file: this.file, scopes: this.scopes };
    this.file = fn.file;
    this.begin(fn, ctx);
    fn.arity = sym.params.length;
    fn.isAsync = true;
    this.line = d.span.line;
    for (let i = 0; i < fn.arity; i++) if (ctx.locals[i].captured) this.emit("BOX", i);
    this.pushScope();
    for (let i = 0; i < fn.arity; i++) this.declare(ctx.locals[i]);
    const spec = {
      name: d.name, kind: d.aiKind, file: fn.file, line: d.span.line,
      model: cfg.model, temperature: cfg.temperature, maxTokens: cfg.maxTokens, retries: cfg.retries,
      timeoutMs: cfg.timeoutMs, budgetUsd: cfg.budgetUsd, maxSteps: cfg.maxSteps, allow: cfg.allow,
      params: d.params.map((p, i) => [p.name, this.desc(sym.params[i])]),
      output: this.desc(sym.aiOutput!),
      tools: cfg.tools.map((t) => ({
        name: t.name, fn: this.fnFor(t), doc: t.decl?.doc ?? "",
        params: t.paramNames.map((n, i) => [n, this.desc(t.params[i])]),
        output: this.desc(t.ret), approve: cfg.approve.includes(t),
      })),
    };
    this.emit("CONST", new AiSpec(spec));
    if (cfg.instructions) this.expr(cfg.instructions); else this.emit("CONST", "");
    for (let i = 0; i < fn.arity; i++) this.loadLocal(ctx.locals[i]);
    this.emit("NEW_LIST", fn.arity);
    this.emit("CALL_NATIVE", "ai.invoke", 3);
    this.emit("AWAIT");
    this.emit("RETURN");
    this.popScope();
    this.end();
    Object.assign(this, saved);
    return fn;
  }

  private lowerFunction(sym: FuncSym, initOf?: ClassSym): IRFunction {
    if (sym.aiDecl) return this.lowerAi(sym);
    const fn = this.fnFor(sym);
    const decl = sym.decl!;
    const ctx = sym.ctx as FnContext;
    const saved = { cur: this.cur, ctx: this.ctx, loops: this.loops, file: this.file, scopes: this.scopes };
    this.file = fn.file;
    this.begin(fn, ctx);
    fn.arity = sym.params.length + (sym.hasSelf ? 1 : 0);
    fn.isAsync = sym.isAsync;
    this.line = decl.span.line;
    for (let i = 0; i < fn.arity; i++) if (ctx.locals[i].captured) this.emit("BOX", i);
    this.pushScope();
    for (let i = 0; i < fn.arity; i++) this.declare(ctx.locals[i]);
    if (initOf) {
      for (const f of initOf.fields) {
        if (!f.decl.init) continue;
        this.line = f.decl.span.line;
        this.loadLocal(ctx.locals[0]);
        this.expr(f.decl.init);
        this.emit("SET_FIELD", f.index);
      }
    }
    this.block(decl.body!);
    if (initOf) this.loadLocal(ctx.locals[0]);
    else this.emit("NIL");
    this.emit("RETURN");
    this.popScope();
    this.end();
    Object.assign(this, saved);
    return fn;
  }

  // ---------- emission ----------
  private emit(op: Op, ...args: Operand[]) { this.cur.code.push({ op, args, line: this.line }); }
  private label(): Label { return new Label(this.labelId++); }
  private place(l: Label) { this.emit("LABEL", l); }

  private loadLocal(sym: LocalSym) {
    if (sym.ctx !== this.ctx) throw new Error(`internal: local '${sym.name}' accessed from another function`);
    this.emit(sym.captured ? "LOAD_CELL" : "LOAD_LOCAL", sym.slot);
  }
  /** Store top of stack into a local. `fresh` creates a new cell for captured variables (declarations). */
  private storeLocal(sym: LocalSym, fresh: boolean) {
    if (sym.captured) {
      if (fresh) { this.emit("STORE_LOCAL", sym.slot); this.emit("BOX", sym.slot); }
      else this.emit("STORE_CELL", sym.slot);
    } else this.emit("STORE_LOCAL", sym.slot);
    if (fresh) this.declare(sym);
  }
  private loadRef(ref: IdentRef) {
    switch (ref.kind) {
      case "local": this.loadLocal(ref.sym); break;
      case "upval": this.emit("LOAD_UPVAL", ref.index); break;
      case "global": this.emit("LOAD_GLOBAL", ref.sym.slot); break;
      case "fnval": this.emit("CLOSURE", this.fnFor(ref.sym), []); break;
      case "none": this.emit("NONE"); break;
    }
  }
  private storeRef(ref: IdentRef) {
    switch (ref.kind) {
      case "local": this.storeLocal(ref.sym, false); break;
      case "upval": this.emit("STORE_UPVAL", ref.index); break;
      case "global": this.emit("STORE_GLOBAL", ref.sym.slot); break;
      default: throw new Error("internal: invalid store target");
    }
  }

  // ---------- statements ----------
  private block(b: A.Block) {
    this.pushScope();
    for (const s of b.stmts) this.stmt(s);
    this.popScope();
  }

  private stmt(s: A.Stmt) {
    this.line = s.span.line;
    switch (s.kind) {
      case "let":
        this.expr(s.init);
        if ((s.sym as GlobalSym).kind === "global") this.emit("STORE_GLOBAL", (s.sym as GlobalSym).slot);
        else this.storeLocal(s.sym as LocalSym, true);
        break;
      case "expr": this.expr(s.expr); this.emit("POP"); break;
      case "return":
        if (this.ctx.kind === "init") this.loadLocal(this.ctx.locals[0]);
        else if (s.value) this.expr(s.value);
        else this.emit("NIL");
        this.emit("RETURN");
        break;
      case "if": {
        const lElse = this.label(), lEnd = this.label();
        this.expr(s.cond);
        this.emit("JUMP_IF_FALSE", lElse);
        this.block(s.then);
        if (s.else) {
          this.emit("JUMP", lEnd);
          this.place(lElse);
          if (s.else.kind === "if") this.stmt(s.else); else this.block(s.else);
          this.place(lEnd);
        } else this.place(lElse);
        break;
      }
      case "while": {
        const lStart = this.label(), lEnd = this.label();
        this.place(lStart);
        this.expr(s.cond);
        this.emit("JUMP_IF_FALSE", lEnd);
        this.loops.push({ brk: lEnd, cont: lStart });
        this.block(s.body);
        this.loops.pop();
        this.emit("JUMP", lStart);
        this.place(lEnd);
        break;
      }
      case "for": this.forStmt(s); break;
      case "break": this.emit("JUMP", this.loops[this.loops.length - 1].brk); break;
      case "continue": this.emit("JUMP", this.loops[this.loops.length - 1].cont); break;
      case "assign": this.assign(s); break;
      case "block": this.block(s); break;
    }
  }

  private forStmt(s: A.ForStmt) {
    this.pushScope();
    this.forStmtInner(s);
    this.popScope();
  }

  private forStmtInner(s: A.ForStmt) {
    const [a, b] = s.hidden as LocalSym[];
    const v = s.sym as LocalSym;
    const lCond = this.label(), lStep = this.label(), lEnd = this.label();
    if (s.iterKind === "range") {
      const r = s.iterable as A.RangeExpr;
      this.expr(r.lo); this.emit("STORE_LOCAL", a.slot);
      this.expr(r.hi); this.emit("STORE_LOCAL", b.slot);
      this.place(lCond);
      this.emit("LOAD_LOCAL", a.slot); this.emit("LOAD_LOCAL", b.slot);
      this.emit(r.inclusive ? "LE" : "LT");
      this.emit("JUMP_IF_FALSE", lEnd);
      this.emit("LOAD_LOCAL", a.slot);
      this.storeLocal(v, true);
      this.loops.push({ brk: lEnd, cont: lStep });
      this.block(s.body);
      this.loops.pop();
      this.place(lStep);
      // Inclusive loop ending at the maximum Integer must not overflow: stop before incrementing.
      if (r.inclusive) {
        this.emit("LOAD_LOCAL", a.slot); this.emit("LOAD_LOCAL", b.slot); this.emit("EQ");
        this.emit("JUMP_IF_TRUE", lEnd);
      }
      this.emit("LOAD_LOCAL", a.slot); this.emit("CONST", 1n); this.emit("ADD_I"); this.emit("STORE_LOCAL", a.slot);
      this.emit("JUMP", lCond);
      this.place(lEnd);
      return;
    }
    this.expr(s.iterable);
    this.emit("ITER_ARRAY");
    this.emit("STORE_LOCAL", a.slot);
    this.emit("CONST", 0); this.emit("STORE_LOCAL", b.slot);
    this.place(lCond);
    this.emit("LOAD_LOCAL", b.slot); this.emit("LOAD_LOCAL", a.slot); this.emit("LEN"); this.emit("LT");
    this.emit("JUMP_IF_FALSE", lEnd);
    this.emit("LOAD_LOCAL", a.slot); this.emit("LOAD_LOCAL", b.slot); this.emit("ARRAY_GET");
    this.storeLocal(v, true);
    this.loops.push({ brk: lEnd, cont: lStep });
    this.block(s.body);
    this.loops.pop();
    this.place(lStep);
    this.emit("LOAD_LOCAL", b.slot); this.emit("CONST", 1); this.emit("ADD_F"); this.emit("STORE_LOCAL", b.slot);
    this.emit("JUMP", lCond);
    this.place(lEnd);
  }

  private arithOp(op: string, t: Type | undefined): Op {
    const pt = t ? prune(t) : undefined;
    if (op === "+" && pt && isPrim(pt, "String")) return "CONCAT";
    const isF = pt && isPrim(pt, "Float");
    const map: Record<string, [Op, Op]> = { "+": ["ADD_I", "ADD_F"], "-": ["SUB_I", "SUB_F"], "*": ["MUL_I", "MUL_F"], "/": ["DIV_I", "DIV_F"], "%": ["MOD_I", "MOD_F"] };
    return map[op][isF ? 1 : 0];
  }

  private assign(s: A.AssignStmt) {
    const t = s.target;
    const compound = s.op !== "=";
    const op = compound ? this.arithOp(s.op[0], s.opType) : undefined;
    if (t.kind === "ident") {
      const ref = t.ref as IdentRef;
      if (compound) { this.loadRef(ref); this.expr(s.value); this.emit(op!); }
      else this.expr(s.value);
      this.storeRef(ref);
    } else if (t.kind === "member") {
      const mt = t.target as MemberTarget;
      if (mt.kind !== "field") throw new Error("internal: bad member assignment");
      this.expr(t.object);
      if (compound) { this.emit("DUP"); this.emit("GET_FIELD", mt.index); this.expr(s.value); this.emit(op!); }
      else this.expr(s.value);
      this.emit("SET_FIELD", mt.index);
    } else if (t.kind === "index") {
      this.expr(t.object);
      this.expr(t.index);
      if (compound) { this.emit("DUP2"); this.emit("INDEX_GET"); this.expr(s.value); this.emit(op!); }
      else this.expr(s.value);
      this.emit("INDEX_SET");
    }
  }

  // ---------- expressions ----------
  private expr(e: A.Expr) {
    const prevLine = this.line;
    if (e.span.line > 0 && e.span.file === this.file) this.line = e.span.line;
    this.exprInner(e);
    this.line = prevLine;
  }

  private exprInner(e: A.Expr) {
    switch (e.kind) {
      case "int": this.emit("CONST", e.value); break;
      case "float": this.emit("CONST", e.value); break;
      case "string": this.emit("CONST", e.value); break;
      case "bool": this.emit(e.value ? "TRUE" : "FALSE"); break;
      case "template": {
        let n = 0;
        for (const p of e.parts) {
          if (typeof p === "string") this.emit("CONST", p);
          else { this.expr(p); if (!isPrim(p.ty!, "String")) this.emit("STRINGIFY"); }
          if (++n > 1) this.emit("CONCAT");
        }
        if (n === 0) this.emit("CONST", "");
        break;
      }
      case "list": for (const it of e.items) this.expr(it); this.emit("NEW_LIST", e.items.length); break;
      case "set": for (const it of e.items) this.expr(it); this.emit("NEW_SET", e.items.length); break;
      case "map": for (const en of e.entries) { this.expr(en.key); this.expr(en.value); } this.emit("NEW_MAP", e.entries.length); break;
      case "ident": case "self": this.loadRef(e.ref as IdentRef); break;
      case "unary":
        this.expr(e.operand);
        if (e.op === "!") this.emit("NOT");
        else this.emit(isPrim(e.ty!, "Float") ? "NEG_F" : "NEG_I");
        break;
      case "binary": this.binary(e); break;
      case "call": this.call(e); break;
      case "member": {
        const mt = e.target as MemberTarget;
        if (mt.kind === "global") this.emit("LOAD_GLOBAL", mt.sym.slot);
        else { this.expr(e.object); this.emit("GET_FIELD", mt.index); }
        break;
      }
      case "index": this.expr(e.object); this.expr(e.index); this.emit("INDEX_GET"); break;
      case "lambda": this.lambda(e); break;
      case "match": this.match(e); break;
      case "range":
        this.expr(e.lo); this.expr(e.hi); this.emit(e.inclusive ? "TRUE" : "FALSE");
        this.emit("CALL_NATIVE", "range", 3);
        break;
      case "await": this.expr(e.operand); this.emit("AWAIT"); break;
      case "try": {
        const lOk = this.label();
        this.expr(e.operand);
        this.emit("DUP");
        this.emit(e.isResult ? "IS_OK" : "IS_SOME");
        this.emit("JUMP_IF_TRUE", lOk);
        this.emit("RETURN");
        this.place(lOk);
        this.emit("UNWRAP");
        break;
      }
    }
  }

  private binary(e: A.Binary) {
    switch (e.op) {
      case "&&": case "||": {
        const lShort = this.label(), lEnd = this.label();
        this.expr(e.left);
        this.emit(e.op === "&&" ? "JUMP_IF_FALSE" : "JUMP_IF_TRUE", lShort);
        this.expr(e.right);
        this.emit("JUMP", lEnd);
        this.place(lShort);
        this.emit(e.op === "&&" ? "FALSE" : "TRUE");
        this.place(lEnd);
        return;
      }
      case "??": {
        const lNone = this.label(), lEnd = this.label();
        this.expr(e.left);
        this.emit("DUP"); this.emit("IS_SOME"); this.emit("JUMP_IF_FALSE", lNone);
        this.emit("UNWRAP"); this.emit("JUMP", lEnd);
        this.place(lNone);
        this.emit("POP");
        this.expr(e.right);
        this.place(lEnd);
        return;
      }
    }
    this.expr(e.left);
    this.expr(e.right);
    const cmp: Record<string, Op> = { "==": "EQ", "!=": "NE", "<": "LT", "<=": "LE", ">": "GT", ">=": "GE" };
    if (e.op in cmp) this.emit(cmp[e.op]);
    else this.emit(this.arithOp(e.op, e.operandType));
  }

  private call(e: A.Call) {
    const target = e.target as CallTarget;
    const args = () => { for (const a of e.args) this.expr(a); };
    switch (target.kind) {
      case "fn":
        if (e.reflect) {
          const d = describeType(e.reflect as Type, { classIndex: (c) => this.checker.allClasses.indexOf(c) });
          if (isDescError(d)) throw new Error(`internal: ${d.error}`);
          this.emit("CONST", JSON.stringify(d));
        }
        args();
        if (target.sym.native) this.emit("CALL_NATIVE", target.sym.native, e.args.length + (e.reflect ? 1 : 0));
        else this.emit("CALL", this.fnFor(target.sym), e.args.length);
        break;
      case "method":
        this.expr((e.callee as A.Member).object);
        args();
        if (target.sym.native) this.emit("CALL_NATIVE", target.sym.native, e.args.length + 1);
        else this.emit("CALL", this.fnFor(target.sym), e.args.length + 1);
        break;
      case "dyn":
        this.expr((e.callee as A.Member).object);
        args();
        this.emit("CALL_METHOD", target.name, e.args.length);
        break;
      case "construct":
        this.emit("NEW_OBJECT", target.cls);
        args();
        this.emit("CALL", this.fnFor(target.cls.init!), e.args.length + 1);
        break;
      case "closure":
        this.expr(e.callee);
        args();
        this.emit("CALL_CLOSURE", e.args.length);
        break;
      case "variant":
        if (e.args.length === 0) this.emit("NIL"); else args();
        this.emit(target.tag === "Some" ? "SOME" : target.tag === "Ok" ? "OK" : "ERR");
        break;
      case "range":
        throw new Error("internal: range call");
    }
  }

  private lambda(e: A.Lambda) {
    const info = e.info as LambdaInfo;
    const fn = new IRFunction(this.fns.length, `<lambda ${this.file}:${e.span.line}>`, this.file);
    this.fns.push(fn);
    const saved = { cur: this.cur, ctx: this.ctx, loops: this.loops, line: this.line, scopes: this.scopes };
    this.begin(fn, info.ctx);
    fn.arity = info.params.length;
    fn.upvals = info.ctx.captures.map((c) => c.sym.name);
    for (const p of info.params) if (p.captured) this.emit("BOX", p.slot);
    this.pushScope();
    for (const p of info.params) this.declare(p);
    if (e.body.kind === "block") {
      this.block(e.body);
      this.emit("NIL");
    } else {
      this.expr(e.body);
    }
    this.emit("RETURN");
    this.popScope();
    this.end();
    Object.assign(this, saved);
    this.emit("CLOSURE", fn, info.ctx.captures.map((c) => ({ kind: c.source.kind === "local" ? 0 : 1, index: c.source.index })));
  }

  private match(e: A.MatchExpr) {
    const h = e.hidden as LocalSym;
    const lEnd = this.label();
    this.expr(e.subject);
    this.emit("STORE_LOCAL", h.slot);
    for (const arm of e.arms) {
      const lNext = this.label();
      this.pushScope();
      this.pattern(arm.pattern, () => this.emit("LOAD_LOCAL", h.slot), lNext);
      if (arm.body.kind === "block") { this.block(arm.body); this.emit("NIL"); }
      else this.expr(arm.body as A.Expr);
      this.popScope();
      this.emit("JUMP", lEnd);
      this.place(lNext);
    }
    this.emit("CONST", "no match arm matched");
    this.emit("CALL_NATIVE", "panic", 1);
    this.place(lEnd);
  }

  private pattern(p: A.Pattern, load: () => void, fail: Label) {
    switch (p.kind) {
      case "wildcard": return;
      case "bind": load(); this.storeLocal(p.sym as LocalSym, true); return;
      case "literal": load(); this.expr(p.value); this.emit("EQ"); this.emit("JUMP_IF_FALSE", fail); return;
      case "none": load(); this.emit("IS_SOME"); this.emit("JUMP_IF_TRUE", fail); return;
      case "variant": {
        load();
        if (p.tag === "Some") { this.emit("IS_SOME"); this.emit("JUMP_IF_FALSE", fail); }
        else { this.emit("IS_OK"); this.emit(p.tag === "Ok" ? "JUMP_IF_FALSE" : "JUMP_IF_TRUE", fail); }
        this.pattern(p.inner, () => { load(); this.emit("UNWRAP"); }, fail);
      }
    }
  }
}

/** Small IR clean-up: drop jumps to the immediately following label and unreachable code after RETURN/JUMP. */
function peephole(fn: IRFunction) {
  const out: IRInstr[] = [];
  let dead = false;
  for (let i = 0; i < fn.code.length; i++) {
    const ins = fn.code[i];
    if (ins.op === "LABEL") { dead = false; out.push(ins); continue; }
    if (ins.op === "DBG_START" || ins.op === "DBG_END") { out.push(ins); continue; }
    if (dead) continue;
    if (ins.op === "JUMP") {
      let j = i + 1, skip = false;
      while (j < fn.code.length && (fn.code[j].op === "LABEL" || fn.code[j].op === "DBG_START" || fn.code[j].op === "DBG_END")) { if (fn.code[j].args[0] === ins.args[0]) { skip = true; break; } j++; }
      if (skip) continue;
    }
    out.push(ins);
    if (ins.op === "RETURN" || ins.op === "JUMP") dead = true;
  }
  fn.code = out;
}

export function irToString(p: IRProgram): string {
  const lines: string[] = [];
  const fmt = (a: Operand): string => {
    if (a instanceof Label) return `L${a.id}`;
    if (a instanceof DebugVar) return `${a.name}@${a.slot}`;
    if (a instanceof IRFunction) return `@${a.name}`;
    if (a instanceof AiSpec) return JSON.stringify(a.json((f) => f.id));
    if (typeof a === "bigint") return `${a}i`;
    if (typeof a === "string") return JSON.stringify(a);
    if (Array.isArray(a)) return `[${a.map((c) => (c.kind === 0 ? "local " : "upval ") + c.index).join(", ")}]`;
    if (typeof a === "object" && a && "kind" in a && (a as ClassSym).kind === "class") return `%${(a as ClassSym).name}`;
    return String(a);
  };
  for (const f of p.functions) {
    lines.push(`function ${f.name} (arity ${f.arity}, locals ${f.nlocals}${f.isAsync ? ", async" : ""})`);
    for (const ins of f.code) {
      if (ins.op === "LABEL") lines.push(`  ${fmt(ins.args[0])}:`);
      else if (ins.op === "DBG_START" || ins.op === "DBG_END") lines.push(`    ; ${ins.op === "DBG_START" ? "scope+" : "scope-"} ${fmt(ins.args[0])}`);
      else lines.push(`    ${ins.op.padEnd(14)}${ins.args.map(fmt).join(" ")}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
