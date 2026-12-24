// OUMUA type checker and semantic analyzer.
// Resolves names, infers and checks types, records call/variable targets on the AST
// for the IR lowering stage, and performs flow checks (returns, exhaustiveness, mutability).
import * as A from "./ast.js";
import { DiagnosticBag, Span } from "./diagnostics.js";
import { describeType, isDescError } from "./describe.js";
import {
  ClassSym, FieldSym, FuncSym, IfaceMethod, IfaceSym, ParamType, T, Type,
  containsUnbound, freshParam, freshVar, isHashable, isPrim, prune, substitute, typeToString, unify,
} from "./types.js";

// ---------- Symbols that live only in the checker ----------
export interface LocalSym { kind: "local"; name: string; type: Type; mutable: boolean; slot: number; captured: boolean; ctx: FnContext; span: Span }
export interface GlobalSym { kind: "global"; name: string; type: Type; mutable: boolean; slot: number; moduleId: number; span: Span }
export interface NamespaceSym { kind: "namespace"; name: string; members: Map<string, FuncSym | GlobalSym> }
export type Binding = LocalSym | GlobalSym | FuncSym | ClassSym | IfaceSym | NamespaceSym;

export interface Capture { sym: LocalSym; source: { kind: "local" | "upval"; index: number } }

export type FnKind = "function" | "method" | "init" | "lambda" | "module" | "test";

export class FnContext {
  locals: LocalSym[] = [];
  captures: Capture[] = [];
  loopDepth = 0;
  pendingInfer: { type: Type; span: Span; what: string }[] = [];
  constructor(
    public name: string,
    public kind: FnKind,
    public parent: FnContext | undefined,
    public retType: Type,
    public isAsync: boolean,
    public typeParams: Map<string, Type>,
    public moduleId: number,
    public selfClass?: ClassSym,
  ) {}
  get allowAwait(): boolean { return this.isAsync || this.kind === "module" || this.kind === "test"; }
  newLocal(name: string, type: Type, mutable: boolean, span: Span): LocalSym {
    const sym: LocalSym = { kind: "local", name, type, mutable, slot: this.locals.length, captured: false, ctx: this, span };
    this.locals.push(sym);
    return sym;
  }
  hidden(name: string): LocalSym { return this.newLocal(`<${name}>`, T.Void, true, { file: "", line: 0, col: 0, offset: 0, length: 0 }); }
}

export class Scope {
  map = new Map<string, Binding>();
  constructor(public parent?: Scope) {}
  lookup(name: string): Binding | undefined {
    for (let s: Scope | undefined = this; s; s = s.parent) {
      const b = s.map.get(name);
      if (b) return b;
    }
    return undefined;
  }
  allNames(): string[] {
    const out: string[] = [];
    for (let s: Scope | undefined = this; s; s = s.parent) out.push(...s.map.keys());
    return out;
  }
}

// ---------- Targets recorded on the AST for lowering ----------
export type IdentRef =
  | { kind: "local"; sym: LocalSym }
  | { kind: "upval"; index: number; sym: LocalSym }
  | { kind: "global"; sym: GlobalSym }
  | { kind: "fnval"; sym: FuncSym }
  | { kind: "none" };

export type CallTarget =
  | { kind: "fn"; sym: FuncSym }
  | { kind: "method"; sym: FuncSym } // receiver = callee.object
  | { kind: "dyn"; name: string } // dynamic dispatch on receiver
  | { kind: "construct"; cls: ClassSym }
  | { kind: "closure" }
  | { kind: "variant"; tag: "Some" | "Ok" | "Err" }
  | { kind: "range" };

export type MemberTarget = { kind: "field"; index: number; cls: ClassSym } | { kind: "global"; sym: GlobalSym };
export type IndexTarget = "list" | "map" | "string";

export interface LambdaInfo { ctx: FnContext; params: LocalSym[] }

export interface ModuleInput {
  id: number;
  file: string; // display path
  program: A.Program;
  imports: Map<string, number>; // import path -> module id
  isStd: boolean;
}

export interface ModuleInfo extends ModuleInput {
  scope: Scope;
  exports: Map<string, Binding>;
  importedNames: Set<string>;
  initCtx: FnContext;
  topLevel: (A.Stmt)[];
  functions: FuncSym[];
  classes: ClassSym[];
  namespaceInits: { sym: GlobalSym; init: A.Expr }[];
  tests: { name: string; decl: A.TestDecl; ctx: FnContext }[];
}

export const AI_CAPABILITIES = ["fs.read", "fs.write", "net", "process", "env"];
const AI_TASK_FIELDS = ["instructions", "model", "temperature", "maxTokens", "retries", "timeoutMs", "budgetUsd"];
const AI_AGENT_FIELDS = [...AI_TASK_FIELDS, "tools", "approve", "allow", "maxSteps"];

/** Static configuration of an AI declaration, validated by the checker and embedded by the lowering. */
export interface AiConfig {
  instructions?: A.Expr;
  model: string;
  temperature?: number;
  maxTokens?: number;
  retries: number;
  timeoutMs: number;
  budgetUsd?: number;
  maxSteps: number;
  tools: FuncSym[];
  approve: FuncSym[];
  allow: string[];
}

/** Natives whose type argument (by index) must be available at runtime as a descriptor. */
export const REFLECTIVE_NATIVES: Record<string, number> = { "json.decode": 0 };

const BUILTIN_TYPE_ARITY: Record<string, number> = {
  Integer: 0, Float: 0, String: 0, Boolean: 0, Void: 0, Never: 0,
  List: 1, Map: 2, Set: 1, Optional: 1, Result: 2, Task: 1,
};

export class Checker {
  modules: ModuleInfo[] = [];
  globals: GlobalSym[] = [];
  extensions = new Map<string, Map<string, FuncSym>>();
  allFunctions: FuncSym[] = [];
  allClasses: ClassSym[] = [];
  private stdScope = new Scope();
  private mod!: ModuleInfo;
  private scope!: Scope;
  private ctx!: FnContext;

  constructor(public diags: DiagnosticBag, public testMode = false) {}

  // =====================================================================
  // Program
  // =====================================================================
  checkProgram(inputs: ModuleInput[]): ModuleInfo[] {
    for (const input of inputs) {
      const scope = new Scope(input.isStd ? undefined : this.stdScope);
      const info: ModuleInfo = {
        ...input, scope, exports: new Map(), importedNames: new Set(), topLevel: [], functions: [], classes: [], namespaceInits: [], tests: [],
        initCtx: new FnContext(input.isStd ? "<std>" : `<module ${input.file}>`, "module", undefined, T.Void, false, new Map(), input.id),
      };
      if (input.isStd) info.scope = this.stdScope;
      this.modules.push(info);
      this.mod = info;
      this.scope = info.scope;
      this.ctx = info.initCtx;
      this.declareModule(info);
      this.resolveSignatures(info);
      this.checkConformance(info);
      this.checkTopLevel(info);
      this.checkBodies(info);
      this.finishCtx(info.initCtx);
    }
    return this.modules;
  }

  private err(code: string, msg: string, span: Span, hint?: string) { this.diags.error(code, msg, span, hint); }

  private define(scope: Scope, name: string, b: Binding, span: Span) {
    if (scope.map.has(name)) {
      this.err("E0405", `'${name}' is already declared in this scope`, span);
      return;
    }
    scope.map.set(name, b);
  }

  // ---------- pass 1: declare names ----------
  private declareModule(m: ModuleInfo) {
    for (const item of m.program.items) {
      switch (item.kind) {
        case "class": {
          const sym: ClassSym = { kind: "class", name: item.name, typeParams: [], fields: [], methods: new Map(), implements: [], decl: item, moduleId: m.id };
          this.define(m.scope, item.name, sym, item.span);
          m.classes.push(sym);
          this.allClasses.push(sym);
          if (item.exported) m.exports.set(item.name, sym);
          break;
        }
        case "interface": {
          const sym: IfaceSym = { kind: "iface", name: item.name, typeParams: [], methods: new Map(), decl: item };
          this.define(m.scope, item.name, sym, item.span);
          if (item.exported) m.exports.set(item.name, sym);
          break;
        }
        case "function": {
          const sym = this.newFuncSym(item, item.name, m.id);
          if (item.isNative) sym.native = item.name;
          this.define(m.scope, item.name, sym, item.span);
          m.functions.push(sym);
          if (item.exported) m.exports.set(item.name, sym);
          break;
        }
        case "ai": {
          const fd: A.FunctionDecl = {
            kind: "function", name: item.name, typeParams: [], params: item.params, ret: item.ret,
            body: undefined, isAsync: true, isNative: false, exported: item.exported, span: item.span,
          };
          const sym = this.newFuncSym(fd, item.name, m.id);
          sym.aiDecl = item;
          item.sym = sym;
          this.define(m.scope, item.name, sym, item.span);
          m.functions.push(sym);
          if (item.exported) m.exports.set(item.name, sym);
          break;
        }
        case "namespace": {
          const ns: NamespaceSym = { kind: "namespace", name: item.name, members: new Map() };
          this.define(m.scope, item.name, ns, item.span);
          for (const f of item.functions) {
            const sym = this.newFuncSym(f, `${item.name}.${f.name}`, m.id);
            if (f.isNative) sym.native = `${item.name}.${f.name}`;
            ns.members.set(f.name, sym);
            m.functions.push(sym);
          }
          break;
        }
        case "import": {
          const target = this.modules[m.imports.get(item.path) ?? -1];
          if (!target) { this.err("E0801", `cannot resolve module '${item.path}'`, item.span); break; }
          for (const n of item.names) {
            const b = target.exports.get(n.name);
            if (!b) {
              const hidden = target.scope.map.has(n.name);
              this.err("E0803", `module '${item.path}' has no exported member '${n.name}'`, n.span, hidden ? `add 'export' to its declaration in ${target.file}` : undefined);
              continue;
            }
            this.define(m.scope, n.alias, b, n.span);
            m.importedNames.add(n.alias);
          }
          break;
        }
      }
    }
  }

  private newFuncSym(decl: A.FunctionDecl, qualified: string, moduleId: number): FuncSym {
    const sym: FuncSym = {
      kind: "func", name: decl.name, qualified, typeParams: [], params: [], paramNames: decl.params.map((p) => p.name),
      ret: T.Void, isAsync: decl.isAsync, decl, hasSelf: false, moduleId,
    };
    decl.sym = sym;
    this.allFunctions.push(sym);
    return sym;
  }

  // ---------- pass 2: signatures ----------
  private makeTypeParams(nodes: A.TypeParamNode[], outer: Map<string, Type>): { list: ParamType[]; map: Map<string, Type> } {
    const map = new Map(outer);
    const list: ParamType[] = [];
    for (const n of nodes) {
      const p = freshParam(n.name);
      list.push(p);
      map.set(n.name, p);
    }
    nodes.forEach((n, i) => {
      if (n.bound) {
        const b = this.resolveType(n.bound, map);
        if (prune(b).k !== "iface" && prune(b).k !== "error") this.err("E0306", "a type parameter bound must be an interface", n.bound.span);
        else list[i].bound = b;
      }
    });
    return { list, map };
  }

  private fillFuncSig(sym: FuncSym, decl: A.FunctionDecl, outer: Map<string, Type>) {
    const { list, map } = this.makeTypeParams(decl.typeParams, outer);
    sym.typeParams = list;
    sym.params = decl.params.map((p) => (p.type ? this.resolveType(p.type, map) : T.Error));
    sym.ret = decl.ret ? this.resolveType(decl.ret, map) : T.Void;
    (sym as FuncSym & { tpMap?: Map<string, Type> }).tpMap = map;
  }

  private resolveSignatures(m: ModuleInfo) {
    // Interfaces first (classes reference them), then classes, then functions.
    for (const item of m.program.items) {
      if (item.kind !== "interface") continue;
      const sym = m.scope.map.get(item.name) as IfaceSym;
      if (!sym || sym.kind !== "iface") continue;
      const { list, map } = this.makeTypeParams(item.typeParams, new Map());
      sym.typeParams = list;
      for (const f of item.methods) {
        const tp = this.makeTypeParams(f.typeParams, map);
        const im: IfaceMethod = {
          name: f.name, typeParams: tp.list, paramNames: f.params.map((p) => p.name),
          params: f.params.map((p) => (p.type ? this.resolveType(p.type, tp.map) : T.Error)),
          ret: f.ret ? this.resolveType(f.ret, tp.map) : T.Void, isAsync: f.isAsync,
        };
        if (sym.methods.has(f.name)) this.err("E0405", `duplicate interface method '${f.name}'`, f.span);
        sym.methods.set(f.name, im);
      }
    }
    for (const cls of m.classes) this.resolveClassSig(cls);
    for (const item of m.program.items) {
      if (item.kind === "ai") {
        const sym = item.sym as FuncSym;
        this.fillFuncSig(sym, sym.decl!, new Map());
        sym.aiOutput = sym.ret;
        const aiErr = this.stdScope.lookup("AiError");
        const errT: Type = aiErr?.kind === "class" ? { k: "class", sym: aiErr, args: [] } : T.Error;
        sym.ret = T.result(sym.ret, errT);
        continue;
      }
      if (item.kind === "function" && item.isTool) {
        this.fillFuncSig(item.sym as FuncSym, item, new Map());
        const sym = item.sym as FuncSym;
        if (item.typeParams.length) this.err("E0343", `tool function '${item.name}' cannot be generic`, item.span);
        sym.params.forEach((t, i) => this.requireSerialisable(t, `parameter '${sym.paramNames[i]}' of tool '${item.name}'`, item.params[i].span));
        this.requireSerialisable(sym.ret, `the result of tool '${item.name}'`, item.span);
        continue;
      }
      if (item.kind === "function") this.fillFuncSig(item.sym as FuncSym, item, new Map());
      if (item.kind === "namespace") for (const f of item.functions) this.fillFuncSig(f.sym as FuncSym, f, new Map());
      if (item.kind === "extend") this.declareExtension(item, m);
    }
  }

  private resolveClassSig(cls: ClassSym) {
    const d = cls.decl;
    const { list, map } = this.makeTypeParams(d.typeParams, new Map());
    cls.typeParams = list;
    (cls as ClassSym & { tpMap?: Map<string, Type> }).tpMap = map;
    for (const f of d.fields) {
      if (cls.fields.some((x) => x.name === f.name)) { this.err("E0405", `duplicate field '${f.name}'`, f.span); continue; }
      const fs: FieldSym = { name: f.name, type: this.resolveType(f.type, map), mutable: f.mutable, index: cls.fields.length, hasDefault: !!f.init, decl: f };
      cls.fields.push(fs);
    }
    for (const t of d.implements) {
      const it = this.resolveType(t, map);
      if (prune(it).k !== "iface") { if (prune(it).k !== "error") this.err("E0705", `'${typeToString(it)}' is not an interface`, t.span); continue; }
      cls.implements.push(it);
    }
    // Synthesize a memberwise init if none was written.
    if (!d.init) {
      const required = d.fields.filter((f) => !f.init);
      d.init = {
        kind: "function", name: "init", typeParams: [], isAsync: false, isNative: false, exported: false, span: d.span,
        params: required.map((f) => ({ name: f.name, type: f.type, span: f.span })),
        body: {
          kind: "block", span: d.span,
          stmts: required.map((f) => ({
            kind: "assign", op: "=", span: f.span,
            target: { kind: "member", object: { kind: "self", span: f.span }, name: f.name, span: f.span },
            value: { kind: "ident", name: f.name, span: f.span },
          } as A.AssignStmt)),
        },
      };
    }
    const init = this.newFuncSym(d.init, `${cls.name}.init`, cls.moduleId);
    init.owner = cls; init.hasSelf = true;
    this.fillFuncSig(init, d.init, map);
    init.ret = { k: "class", sym: cls, args: cls.typeParams };
    cls.init = init;
    for (const md of d.methods) {
      if (cls.methods.has(md.name) || cls.fields.some((f) => f.name === md.name)) { this.err("E0405", `duplicate member '${md.name}'`, md.span); continue; }
      const ms = this.newFuncSym(md, `${cls.name}.${md.name}`, cls.moduleId);
      ms.owner = cls; ms.hasSelf = true;
      this.fillFuncSig(ms, md, map);
      cls.methods.set(md.name, ms);
    }
  }

  private extKey(t: Type): string | undefined {
    t = prune(t);
    switch (t.k) {
      case "prim": return t.name;
      case "list": return "List";
      case "map": return "Map";
      case "set": return "Set";
      case "optional": return "Optional";
      case "result": return "Result";
      case "task": return "Task";
      default: return undefined;
    }
  }

  private declareExtension(item: A.ExtendDecl, m: ModuleInfo) {
    if (item.target.kind !== "named") { this.err("E0307", "invalid extend target", item.span); return; }
    const key = item.target.name;
    const receiverParams: ParamType[] = [];
    const map = new Map<string, Type>();
    for (const a of item.target.args) {
      if (a.kind !== "named" || a.args.length) { this.err("E0307", "extend type arguments must be type parameter names", a.span); return; }
      const p = freshParam(a.name);
      receiverParams.push(p);
      map.set(a.name, p);
    }
    const selfType = this.resolveType(item.target, map);
    let table = this.extensions.get(key);
    if (!table) { table = new Map(); this.extensions.set(key, table); }
    for (const f of item.methods) {
      const sym = this.newFuncSym(f, `${key}.${f.name}`, m.id);
      if (f.isNative) sym.native = `${key}.${f.name}`;
      sym.hasSelf = true;
      sym.receiverParams = receiverParams;
      this.fillFuncSig(sym, f, map);
      (sym as FuncSym & { selfType?: Type }).selfType = selfType;
      table.set(f.name, sym);
      m.functions.push(sym);
    }
  }

  resolveType(node: A.TypeNode, tparams: Map<string, Type>): Type {
    switch (node.kind) {
      case "optional": return T.optional(this.resolveType(node.inner, tparams));
      case "func": return T.func(node.params.map((p) => this.resolveType(p, tparams)), this.resolveType(node.ret, tparams));
      case "named": {
        const args = node.args.map((a) => this.resolveType(a, tparams));
        const tp = tparams.get(node.name);
        if (tp) {
          if (args.length) this.err("E0303", `type parameter '${node.name}' does not take type arguments`, node.span);
          return tp;
        }
        if (node.name in BUILTIN_TYPE_ARITY) {
          const want = BUILTIN_TYPE_ARITY[node.name];
          if (args.length !== want) {
            this.err("E0303", `'${node.name}' expects ${want} type argument${want === 1 ? "" : "s"}, got ${args.length}`, node.span);
            return T.Error;
          }
          switch (node.name) {
            case "List": return T.list(args[0]);
            case "Set":
              if (!this.keyOk(args[0]) && prune(args[0]).k !== "error") this.err("E0308", `Set element type must be Integer, Float, String or Boolean, not ${typeToString(args[0])}`, node.span);
              return T.set(args[0]);
            case "Map":
              if (!this.keyOk(args[0]) && prune(args[0]).k !== "error") this.err("E0308", `Map key type must be Integer, Float, String or Boolean, not ${typeToString(args[0])}`, node.span);
              return T.map(args[0], args[1]);
            case "Optional": return T.optional(args[0]);
            case "Result": return T.result(args[0], args[1]);
            case "Task": return T.task(args[0]);
            default: return { k: "prim", name: node.name as "Integer" };
          }
        }
        const b = this.scope.lookup(node.name) ?? this.mod.scope.lookup(node.name);
        if (b && (b.kind === "class" || b.kind === "iface")) {
          if (args.length !== b.typeParams.length) {
            this.err("E0303", `'${node.name}' expects ${b.typeParams.length} type argument(s), got ${args.length}`, node.span);
            return T.Error;
          }
          return b.kind === "class" ? { k: "class", sym: b, args } : { k: "iface", sym: b, args };
        }
        this.err("E0302", `unknown type '${node.name}'`, node.span, this.suggest(node.name, [...Object.keys(BUILTIN_TYPE_ARITY), ...tparams.keys()]));
        return T.Error;
      }
    }
  }

  /** Map keys / Set elements must be hashable. The standard library may be generic over them;
   *  user code must use concrete key types in v0.1 (no Hashable bound yet). */
  private keyOk(t: Type): boolean {
    const p = prune(t);
    if (p.k === "error") return true;
    if (p.k === "param" && this.mod.isStd) return true;
    return isHashable(p);
  }

  // ---------- pass 3: interface conformance ----------
  private checkConformance(m: ModuleInfo) {
    for (const cls of m.classes) {
      for (const it of cls.implements) {
        const iface = prune(it) as Extract<Type, { k: "iface" }>;
        const sub = new Map<number, Type>();
        iface.sym.typeParams.forEach((p, i) => sub.set(p.id, iface.args[i]));
        for (const [name, im] of iface.sym.methods) {
          const cm = cls.methods.get(name);
          const where = cls.decl.span;
          if (!cm) { this.err("E0704", `class '${cls.name}' does not implement '${name}' required by '${iface.sym.name}'`, where); continue; }
          if (cm.typeParams.length !== im.typeParams.length) { this.err("E0704", `method '${name}' has a different number of type parameters than in '${iface.sym.name}'`, cm.decl!.span); continue; }
          const s2 = new Map(sub);
          im.typeParams.forEach((p, i) => s2.set(p.id, cm.typeParams[i]));
          const want = T.func(im.params.map((p) => substitute(p, s2)), substitute(im.ret, s2));
          const have = T.func(cm.params, cm.ret);
          if (!unify(want, have) || im.isAsync !== cm.isAsync) {
            this.err("E0704", `method '${name}' has signature ${typeToString(have)} but '${iface.sym.name}' requires ${typeToString(want)}`, cm.decl!.span);
          }
        }
      }
    }
  }

  // ---------- pass 4: top level statements ----------
  private checkTopLevel(m: ModuleInfo) {
    this.ctx = m.initCtx;
    this.scope = m.scope;
    for (const item of m.program.items) {
      if (item.kind === "namespace") {
        const ns = m.scope.map.get(item.name) as NamespaceSym;
        for (const b of item.bindings) {
          const t = b.type ? this.resolveType(b.type, new Map()) : undefined;
          const it = this.checkExpr(b.init, t);
          if (t) this.expectAssignable(t, it, b.init.span);
          const g = this.newGlobal(b.name, t ?? it, b.mutable, b.span, m.id);
          ns.members.set(b.name, g);
          m.namespaceInits.push({ sym: g, init: b.init });
        }
        continue;
      }
      if (["function", "class", "interface", "import", "extend"].includes(item.kind)) continue;
      if (item.kind === "test") {
        if (!this.testMode) continue;
        const ctx = new FnContext(`test "${item.name}"`, "test", undefined, T.Void, false, new Map(), m.id);
        m.tests.push({ name: item.name, decl: item, ctx });
        continue;
      }
      const stmt = item as A.Stmt;
      m.topLevel.push(stmt);
      if (stmt.kind === "let") {
        const declared = stmt.type ? this.resolveType(stmt.type, new Map()) : undefined;
        const t = this.checkExpr(stmt.init, declared);
        if (declared) this.expectAssignable(declared, t, stmt.init.span);
        else this.checkInferable(t, stmt.init.span, `'${stmt.name}'`);
        if (isPrim(t, "Void")) this.err("E0311", `cannot bind '${stmt.name}' to a Void value`, stmt.init.span);
        const g = this.newGlobal(stmt.name, declared ?? t, stmt.mutable, stmt.span, m.id);
        stmt.sym = g;
        this.define(m.scope, stmt.name, g, stmt.span);
        if (stmt.exported) m.exports.set(stmt.name, g);
      } else {
        this.checkStmt(stmt);
      }
    }
  }

  private newGlobal(name: string, type: Type, mutable: boolean, span: Span, moduleId: number): GlobalSym {
    const g: GlobalSym = { kind: "global", name, type, mutable, slot: this.globals.length, moduleId, span };
    this.globals.push(g);
    return g;
  }

  // ---------- pass 5: function bodies ----------
  private checkBodies(m: ModuleInfo) {
    for (const sym of m.functions) {
      const decl = sym.decl!;
      if (sym.aiDecl) { this.checkAi(sym); continue; }
      if (sym.native) {
        if (decl.body) this.err("E0206", "native functions cannot have a body", decl.span);
        continue;
      }
      if (!decl.body) { this.err("E0230", `function '${decl.name}' needs a body`, decl.span); continue; }
      const selfType = (sym as FuncSym & { selfType?: Type }).selfType;
      this.checkFunctionBody(sym, decl, selfType ? "method" : "function", selfType);
    }
    for (const cls of m.classes) {
      const selfType: Type = { k: "class", sym: cls, args: cls.typeParams };
      this.checkFunctionBody(cls.init!, cls.decl.init!, "init", selfType, cls);
      for (const ms of cls.methods.values()) this.checkFunctionBody(ms, ms.decl!, "method", selfType, cls);
    }
    for (const t of m.tests) {
      this.ctx = t.ctx;
      this.scope = new Scope(m.scope);
      this.checkBlock(t.decl.body, false);
      this.finishCtx(t.ctx);
    }
  }

  private checkFunctionBody(sym: FuncSym, decl: A.FunctionDecl, kind: FnKind, selfType?: Type, cls?: ClassSym) {
    const tpMap = (sym as FuncSym & { tpMap?: Map<string, Type> }).tpMap ?? new Map();
    const ctx = new FnContext(sym.qualified, kind, undefined, sym.ret, sym.isAsync, tpMap, sym.moduleId, cls);
    sym.ctx = ctx;
    const saveScope = this.scope, saveCtx = this.ctx;
    this.ctx = ctx;
    const base = this.modules[sym.moduleId].scope;
    let scope = new Scope(base);
    if (selfType) {
      const selfSym = ctx.newLocal("self", selfType, false, decl.span);
      scope.map.set("self", selfSym);
    }
    // Parameters occupy the slots right after self.
    scope = new Scope(scope);
    const paramScope = scope;
    decl.params.forEach((p, i) => {
      const ls = ctx.newLocal(p.name, sym.params[i], false, p.span);
      this.define(paramScope, p.name, ls, p.span);
    });
    // Field defaults run at the start of init, in a scope that sees neither self nor parameters.
    if (kind === "init" && cls) {
      this.scope = new Scope(base);
      for (const f of cls.fields) {
        if (f.decl.init) {
          const t = this.checkExpr(f.decl.init, f.type);
          this.expectAssignable(f.type, t, f.decl.init.span);
        }
      }
    }
    this.scope = scope;
    (decl as A.FunctionDecl & { paramSyms?: LocalSym[] }).paramSyms = ctx.locals.slice(selfType ? 1 : 0);
    this.checkBlock(decl.body!, false);
    if (kind !== "init" && !isPrim(sym.ret, "Void") && !this.blockReturns(decl.body!)) {
      this.err("E0501", `function '${decl.name}' must return a value of type ${typeToString(sym.ret)} on every path`, decl.span, "add a return statement at the end");
    }
    if (kind === "init" && cls) {
      const assigned = new Set<string>();
      this.collectSelfAssignments(decl.body!, assigned);
      for (const f of cls.fields) {
        if (!f.hasDefault && !assigned.has(f.name)) this.err("E0703", `init of '${cls.name}' must assign field '${f.name}'`, decl.span, `add self.${f.name} = ...`);
      }
    }
    this.finishCtx(ctx);
    this.scope = saveScope; this.ctx = saveCtx;
  }

  private requireSerialisable(t: Type, what: string, span: Span) {
    const d = describeType(t, { classIndex: () => 0 });
    if (isDescError(d)) this.err("E0341", `${what} must be serialisable to JSON: ${d.error}`, span, "use primitives, collections, Optional/Result and classes of those");
  }

  /** Validates an `ai task` / `ai agent` declaration and records its static configuration. */
  private checkAi(sym: FuncSym) {
    const d = sym.aiDecl!;
    const ctx = new FnContext(sym.qualified, "function", undefined, sym.ret, true, new Map(), sym.moduleId);
    sym.ctx = ctx;
    const saveScope = this.scope, saveCtx = this.ctx;
    this.ctx = ctx;
    this.scope = new Scope(this.modules[sym.moduleId].scope);
    d.params.forEach((p, i) => {
      const ls = ctx.newLocal(p.name, sym.params[i], false, p.span);
      this.define(this.scope, p.name, ls, p.span);
      this.requireSerialisable(sym.params[i], `parameter '${p.name}' of ai ${d.aiKind} '${d.name}'`, p.span);
    });
    this.requireSerialisable(sym.aiOutput!, `the output of ai ${d.aiKind} '${d.name}'`, d.ret.span);

    const allowedFields = d.aiKind === "task" ? AI_TASK_FIELDS : AI_AGENT_FIELDS;
    const cfg: AiConfig = { model: "default", retries: 2, timeoutMs: 60_000, maxSteps: 8, tools: [], approve: [], allow: [] };
    const seen = new Set<string>();
    const lit = (e: A.Expr): bigint | number | string | undefined =>
      e.kind === "int" || e.kind === "float" || e.kind === "string" ? e.value : undefined;
    const intField = (f: A.AiField, min: number, max: number): number | undefined => {
      const v = lit(f.value);
      if (typeof v !== "bigint" || v < BigInt(min) || v > BigInt(max)) { this.err("E0349", `'${f.name}' must be an Integer literal between ${min} and ${max}`, f.value.span); return undefined; }
      return Number(v);
    };
    const numField = (f: A.AiField, min: number, max: number): number | undefined => {
      const v = lit(f.value);
      const n = typeof v === "bigint" ? Number(v) : v;
      if (typeof n !== "number" || n < min || n > max) { this.err("E0349", `'${f.name}' must be a number literal between ${min} and ${max}`, f.value.span); return undefined; }
      return n;
    };
    const fnList = (f: A.AiField): FuncSym[] => {
      if (f.value.kind !== "list") { this.err("E0349", `'${f.name}' must be a list of tool functions, e.g. [search, read]`, f.value.span); return []; }
      const out: FuncSym[] = [];
      for (const it of f.value.items) {
        const b = it.kind === "ident" ? this.scope.lookup(it.name) : undefined;
        if (!b || b.kind !== "func" || !b.decl?.isTool) {
          this.err("E0350", `'${it.kind === "ident" ? it.name : "expression"}' is not a tool function`, it.span, "declare it with 'tool function'");
          continue;
        }
        out.push(b);
      }
      return out;
    };
    for (const f of d.fields) {
      if (seen.has(f.name)) { this.err("E0347", `duplicate field '${f.name}'`, f.span); continue; }
      seen.add(f.name);
      if (!allowedFields.includes(f.name)) {
        this.err("E0348", `unknown field '${f.name}' for an ai ${d.aiKind}`, f.span,
          (AI_AGENT_FIELDS.includes(f.name) && d.aiKind === "task") ? `'${f.name}' is only available on 'ai agent'` : this.suggest(f.name, allowedFields) ?? `valid fields: ${allowedFields.join(", ")}`);
        continue;
      }
      switch (f.name) {
        case "instructions": { const t = this.checkExpr(f.value, T.String); this.expectAssignable(T.String, t, f.value.span); cfg.instructions = f.value; break; }
        case "model": {
          const v = lit(f.value);
          if (typeof v !== "string" || !v) this.err("E0349", "'model' must be a string literal: a profile name or \"provider:model\"", f.value.span);
          else cfg.model = v;
          break;
        }
        case "temperature": cfg.temperature = numField(f, 0, 2); break;
        case "maxTokens": cfg.maxTokens = intField(f, 1, 1_000_000); break;
        case "retries": cfg.retries = intField(f, 0, 10) ?? cfg.retries; break;
        case "timeoutMs": cfg.timeoutMs = intField(f, 100, 3_600_000) ?? cfg.timeoutMs; break;
        case "budgetUsd": cfg.budgetUsd = numField(f, 0, 1_000_000); break;
        case "maxSteps": cfg.maxSteps = intField(f, 1, 100) ?? cfg.maxSteps; break;
        case "tools": cfg.tools = fnList(f); break;
        case "approve": cfg.approve = fnList(f); break;
        case "allow": {
          if (f.value.kind !== "list") { this.err("E0349", "'allow' must be a list of capability strings", f.value.span); break; }
          for (const it of f.value.items) {
            if (it.kind !== "string" || !AI_CAPABILITIES.includes(it.value)) {
              this.err("E0352", `unknown capability ${it.kind === "string" ? `'${it.value}'` : "expression"}`, it.span, `capabilities: ${AI_CAPABILITIES.join(", ")}`);
            } else cfg.allow.push(it.value);
          }
          break;
        }
      }
    }
    if (!cfg.instructions) this.err("E0353", `ai ${d.aiKind} '${d.name}' needs 'instructions'`, d.span, 'add: instructions: "..."');
    for (const a of cfg.approve) if (!cfg.tools.includes(a)) this.err("E0351", `'${a.name}' is in 'approve' but not in 'tools'`, d.span);
    d.config = cfg;
    this.finishCtx(ctx);
    this.scope = saveScope; this.ctx = saveCtx;
  }

  private collectSelfAssignments(node: unknown, out: Set<string>) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const n of node) this.collectSelfAssignments(n, out); return; }
    const n = node as { kind?: string; target?: A.Expr };
    if (n.kind === "assign" && n.target?.kind === "member" && n.target.object.kind === "self") out.add(n.target.name);
    if (n.kind === "lambda") return;
    for (const [k, v] of Object.entries(node)) if (k !== "ty" && k !== "sym" && k !== "ref" && k !== "target" && k !== "span") this.collectSelfAssignments(v, out);
  }

  private finishCtx(ctx: FnContext) {
    for (const p of ctx.pendingInfer) {
      if (containsUnbound(p.type)) this.err("E0310", `cannot infer the full type of ${p.what} (${typeToString(p.type)})`, p.span, "add a type annotation, e.g. let xs: List<Integer> = []");
    }
    ctx.pendingInfer = [];
  }

  private checkInferable(t: Type, span: Span, what: string) {
    if (containsUnbound(t)) this.ctx.pendingInfer.push({ type: t, span, what });
  }

  // =====================================================================
  // Statements
  // =====================================================================
  private checkBlock(b: A.Block, newScope = true) {
    const save = this.scope;
    if (newScope) this.scope = new Scope(this.scope);
    for (const s of b.stmts) this.checkStmt(s);
    this.scope = save;
  }

  private checkStmt(s: A.Stmt) {
    switch (s.kind) {
      case "let": {
        const declared = s.type ? this.resolveType(s.type, this.ctx.typeParams) : undefined;
        const t = this.checkExpr(s.init, declared);
        if (declared) this.expectAssignable(declared, t, s.init.span);
        else this.checkInferable(t, s.init.span, `'${s.name}'`);
        if (isPrim(t, "Void")) this.err("E0311", `cannot bind '${s.name}' to a Void value`, s.init.span);
        const sym = this.ctx.newLocal(s.name, declared ?? t, s.mutable, s.span);
        s.sym = sym;
        this.define(this.scope, s.name, sym, s.span);
        break;
      }
      case "expr": this.checkExpr(s.expr); break;
      case "return": {
        if (this.ctx.kind === "module" || this.ctx.kind === "test") { this.err("E0502", "return is only allowed inside a function", s.span); break; }
        const want = this.ctx.retType;
        if (this.ctx.kind === "init") {
          if (s.value) this.err("E0503", "init cannot return a value", s.value.span);
          break;
        }
        if (!s.value) {
          if (!isPrim(want, "Void") && !unify(want, T.Void)) this.err("E0504", `missing return value of type ${typeToString(want)}`, s.span);
          break;
        }
        const t = this.checkExpr(s.value, want);
        if (isPrim(want, "Void") && !isPrim(t, "Never")) { this.err("E0505", "this function returns Void; remove the return value", s.value.span); break; }
        this.expectAssignable(want, t, s.value.span);
        break;
      }
      case "if": {
        this.expectBool(s.cond);
        this.checkBlock(s.then);
        if (s.else) s.else.kind === "if" ? this.checkStmt(s.else) : this.checkBlock(s.else);
        break;
      }
      case "while": {
        this.expectBool(s.cond);
        this.ctx.loopDepth++;
        this.checkBlock(s.body);
        this.ctx.loopDepth--;
        break;
      }
      case "for": this.checkFor(s); break;
      case "break": case "continue":
        if (this.ctx.loopDepth === 0) this.err("E0506", `'${s.kind}' outside of a loop`, s.span);
        break;
      case "assign": this.checkAssign(s); break;
      case "block": this.checkBlock(s); break;
    }
  }

  private expectBool(e: A.Expr) {
    const t = this.checkExpr(e, T.Boolean);
    if (!unify(T.Boolean, t) && !isPrim(t, "Never")) this.err("E0301", `condition must be Boolean, found ${typeToString(t)}`, e.span);
  }

  private checkFor(s: A.ForStmt) {
    let elem: Type = T.Error;
    if (s.iterable.kind === "range") {
      this.expectType(T.Integer, s.iterable.lo);
      this.expectType(T.Integer, s.iterable.hi);
      s.iterable.ty = T.list(T.Integer);
      s.iterKind = "range";
      elem = T.Integer;
    } else {
      const t = prune(this.checkExpr(s.iterable));
      switch (t.k) {
        case "list": s.iterKind = "list"; elem = t.elem; break;
        case "set": s.iterKind = "set"; elem = t.elem; break;
        case "map": s.iterKind = "map"; elem = t.key; break;
        case "prim":
          if (t.name === "String") { s.iterKind = "string"; elem = T.String; break; }
        // falls through
        default:
          if (t.k !== "error") this.err("E0320", `cannot iterate over ${typeToString(t)}`, s.iterable.span, "for loops accept List, Set, Map, String and ranges like 0..10");
      }
    }
    s.hidden = [this.ctx.hidden("a"), this.ctx.hidden("b")];
    const save = this.scope;
    this.scope = new Scope(this.scope);
    const sym = this.ctx.newLocal(s.name, elem, false, s.span);
    s.sym = sym;
    this.scope.map.set(s.name, sym);
    this.ctx.loopDepth++;
    this.checkBlock(s.body);
    this.ctx.loopDepth--;
    this.scope = save;
  }

  private checkAssign(s: A.AssignStmt) {
    const tgt = s.target;
    let targetType: Type = T.Error;
    if (tgt.kind === "ident") {
      const b = this.scope.lookup(tgt.name);
      targetType = this.checkExpr(tgt);
      if (b && (b.kind === "local" || b.kind === "global")) {
        if (!b.mutable) this.err("E0402", `cannot assign to immutable binding '${tgt.name}'`, tgt.span, `declare it with 'var' instead of 'let'`);
        if (b.kind === "global" && this.mod.importedNames.has(tgt.name)) this.err("E0403", `cannot assign to imported binding '${tgt.name}'`, tgt.span);
      } else if (b) {
        this.err("E0214", `cannot assign to '${tgt.name}'`, tgt.span);
      }
    } else if (tgt.kind === "member") {
      targetType = this.checkExpr(tgt);
      const mt = tgt.target as MemberTarget | undefined;
      if (mt?.kind === "field") {
        const f = mt.cls.fields[mt.index];
        const inInit = this.ctx.kind === "init" && tgt.object.kind === "self";
        if (!f.mutable && !inInit) this.err("E0404", `field '${f.name}' is immutable`, tgt.span, `declare it with 'var' to allow assignment outside init`);
      } else if (mt?.kind === "global") {
        this.err("E0402", `cannot assign to '${tgt.name}'`, tgt.span);
      }
    } else if (tgt.kind === "index") {
      targetType = this.checkExpr(tgt);
      if (tgt.target === "string") this.err("E0406", "strings are immutable", tgt.span);
    } else {
      this.err("E0214", "invalid assignment target", tgt.span);
      return;
    }
    if (s.op === "=") {
      const vt = this.checkExpr(s.value, targetType);
      this.expectAssignable(targetType, vt, s.value.span);
    } else {
      const op = s.op[0];
      const vt = this.checkExpr(s.value, targetType);
      s.opType = this.arithType(op, targetType, vt, s.span);
    }
  }

  // =====================================================================
  // Expressions
  // =====================================================================
  checkExpr(e: A.Expr, expected?: Type): Type {
    const t = this.checkExprInner(e, expected);
    e.ty = t;
    return t;
  }

  private checkExprInner(e: A.Expr, expected?: Type): Type {
    switch (e.kind) {
      case "int":
        if (e.value > 9223372036854775807n || e.value < -9223372036854775808n) this.err("E0312", "integer literal out of 64-bit range", e.span);
        return T.Integer;
      case "float": return T.Float;
      case "string": return T.String;
      case "bool": return T.Boolean;
      case "template":
        for (const p of e.parts) if (typeof p !== "string") {
          const t = this.checkExpr(p);
          if (isPrim(t, "Void")) this.err("E0313", "cannot interpolate a Void value", p.span);
        }
        return T.String;
      case "list": {
        const exp = expected && prune(expected);
        const elem: Type = exp?.k === "list" ? exp.elem : freshVar();
        for (const it of e.items) this.expectAssignable(elem, this.checkExpr(it, elem), it.span);
        return T.list(elem);
      }
      case "set": {
        const exp = expected && prune(expected);
        const elem: Type = exp?.k === "set" ? exp.elem : freshVar();
        for (const it of e.items) this.expectAssignable(elem, this.checkExpr(it, elem), it.span);
        if (e.items.length && !isHashable(elem) && prune(elem).k !== "var" && prune(elem).k !== "error") this.err("E0308", `Set element type must be Integer, Float, String or Boolean, not ${typeToString(elem)}`, e.span);
        return T.set(elem);
      }
      case "map": {
        const exp = expected && prune(expected);
        const kt: Type = exp?.k === "map" ? exp.key : freshVar();
        const vt: Type = exp?.k === "map" ? exp.value : freshVar();
        for (const en of e.entries) {
          this.expectAssignable(kt, this.checkExpr(en.key, kt), en.key.span);
          this.expectAssignable(vt, this.checkExpr(en.value, vt), en.value.span);
        }
        if (e.entries.length && !isHashable(kt) && prune(kt).k !== "error") this.err("E0308", `Map key type must be Integer, Float, String or Boolean, not ${typeToString(kt)}`, e.span);
        return T.map(kt, vt);
      }
      case "ident": return this.checkIdent(e, expected);
      case "self": {
        const b = this.scope.lookup("self");
        if (!b || b.kind !== "local") { this.err("E0407", "'self' is only available inside methods and init", e.span); return T.Error; }
        e.ref = this.localRef(b);
        return b.type;
      }
      case "unary": {
        if (e.op === "!") { this.expectType(T.Boolean, e.operand); return T.Boolean; }
        const t = this.checkExpr(e.operand, expected);
        if (!isPrim(t, "Integer") && !isPrim(t, "Float")) {
          if (prune(t).k !== "error") this.err("E0330", `unary '-' needs Integer or Float, found ${typeToString(t)}`, e.span);
          return T.Error;
        }
        return prune(t);
      }
      case "binary": return this.checkBinary(e, expected);
      case "call": return this.checkCall(e, expected);
      case "member": return this.checkMember(e);
      case "index": return this.checkIndex(e);
      case "lambda": return this.checkLambda(e, expected);
      case "match": return this.checkMatch(e, expected);
      case "range":
        this.expectType(T.Integer, e.lo);
        this.expectType(T.Integer, e.hi);
        return T.list(T.Integer);
      case "await": {
        if (!this.ctx.allowAwait) this.err("E0510", "'await' is only allowed inside async functions or at module top level", e.span, "mark the enclosing function 'async'");
        const exp = expected ? T.task(expected) : undefined;
        const t = prune(this.checkExpr(e.operand, exp));
        if (t.k === "task") return t.inner;
        if (t.k !== "error") this.err("E0511", `'await' expects a Task, found ${typeToString(t)}`, e.operand.span);
        return T.Error;
      }
      case "try": {
        const t = prune(this.checkExpr(e.operand));
        const ret = prune(this.ctx.retType);
        if (this.ctx.kind === "module" || this.ctx.kind === "test" || this.ctx.kind === "init") {
          this.err("E0520", "'?' can only be used inside a function that returns Result or Optional", e.span);
          return T.Error;
        }
        if (t.k === "result") {
          e.isResult = true;
          if (ret.k === "result") {
            if (!unify(ret.err, t.err)) this.err("E0521", `'?' error type ${typeToString(t.err)} does not match the function's error type ${typeToString(ret.err)}`, e.span);
          } else if (ret.k !== "error") this.err("E0520", `'?' on a Result requires the function to return Result, but it returns ${typeToString(ret)}`, e.span);
          return t.ok;
        }
        if (t.k === "optional") {
          e.isResult = false;
          if (ret.k !== "optional" && ret.k !== "error") this.err("E0520", `'?' on an Optional requires the function to return an Optional, but it returns ${typeToString(ret)}`, e.span);
          return t.inner;
        }
        if (t.k !== "error") this.err("E0522", `'?' expects a Result or Optional, found ${typeToString(t)}`, e.span);
        return T.Error;
      }
    }
  }

  private localRef(sym: LocalSym): IdentRef {
    if (sym.ctx === this.ctx) return { kind: "local", sym };
    return { kind: "upval", index: this.captureIndex(this.ctx, sym), sym };
  }

  private captureIndex(ctx: FnContext, sym: LocalSym): number {
    const existing = ctx.captures.findIndex((c) => c.sym === sym);
    if (existing >= 0) return existing;
    sym.captured = true;
    if (!ctx.parent) throw new Error("internal: capture without parent");
    const source = sym.ctx === ctx.parent
      ? { kind: "local" as const, index: sym.slot }
      : { kind: "upval" as const, index: this.captureIndex(ctx.parent, sym) };
    ctx.captures.push({ sym, source });
    return ctx.captures.length - 1;
  }

  private checkIdent(e: A.Ident, expected?: Type): Type {
    const b = this.scope.lookup(e.name);
    if (!b) {
      if (e.name === "None") {
        e.ref = { kind: "none" } satisfies IdentRef;
        const exp = expected && prune(expected);
        return exp?.k === "optional" ? exp : T.optional(freshVar());
      }
      if (e.name === "Some" || e.name === "Ok" || e.name === "Err") {
        this.err("E0408", `'${e.name}' must be called with a value, e.g. ${e.name}(x)`, e.span);
        return T.Error;
      }
      this.err("E0401", `undefined name '${e.name}'`, e.span, this.suggest(e.name, this.scope.allNames()));
      return T.Error;
    }
    switch (b.kind) {
      case "local": e.ref = this.localRef(b); return b.type;
      case "global": e.ref = { kind: "global", sym: b } satisfies IdentRef; return b.type;
      case "func": {
        if (b.native) { this.err("E0450", `built-in function '${b.name}' cannot be used as a value in v0.1`, e.span, `wrap it: fn(x) => ${b.name}(x)`); return T.Error; }
        e.ref = { kind: "fnval", sym: b } satisfies IdentRef;
        const sub = new Map<number, Type>();
        for (const tp of b.typeParams) sub.set(tp.id, freshVar());
        const ret = substitute(b.ret, sub);
        return T.func(b.params.map((p) => substitute(p, sub)), b.isAsync ? T.task(ret) : ret);
      }
      case "class": this.err("E0409", `class '${b.name}' is not a value; call it to construct an instance: ${b.name}(...)`, e.span); return T.Error;
      case "iface": this.err("E0409", `interface '${b.name}' is not a value`, e.span); return T.Error;
      case "namespace": this.err("E0409", `namespace '${b.name}' is not a value; access a member like ${b.name}.member`, e.span); return T.Error;
    }
  }

  private arithType(op: string, lt: Type, rt: Type, span: Span): Type {
    const l = prune(lt), r = prune(rt);
    if (l.k === "error" || r.k === "error") return T.Error;
    if (op === "+" && isPrim(l, "String") && isPrim(r, "String")) return T.String;
    if ((isPrim(l, "Integer") || isPrim(l, "Float")) && unify(l, r)) return l;
    if (op === "+" && (isPrim(l, "String") || isPrim(r, "String"))) {
      this.err("E0331", `cannot add ${typeToString(l)} and ${typeToString(r)}`, span, "convert explicitly with .toString() or use interpolation: \"${value}\"");
    } else if ((isPrim(l, "Integer") && isPrim(r, "Float")) || (isPrim(l, "Float") && isPrim(r, "Integer"))) {
      this.err("E0331", `operator '${op}' cannot mix Integer and Float`, span, "convert explicitly with .toFloat() or .toInteger()");
    } else {
      this.err("E0331", `operator '${op}' cannot be applied to ${typeToString(l)} and ${typeToString(r)}`, span);
    }
    return T.Error;
  }

  private checkBinary(e: A.Binary, expected?: Type): Type {
    switch (e.op) {
      case "&&": case "||":
        this.expectType(T.Boolean, e.left);
        this.expectType(T.Boolean, e.right);
        return T.Boolean;
      case "==": case "!=": {
        const lt = this.checkExpr(e.left);
        const rt = this.checkExpr(e.right, lt);
        if (!unify(lt, rt) && !this.assignable(lt, rt) && !this.assignable(rt, lt)) this.err("E0332", `cannot compare ${typeToString(lt)} with ${typeToString(rt)}`, e.span);
        e.operandType = lt;
        return T.Boolean;
      }
      case "<": case "<=": case ">": case ">=": {
        const lt = this.checkExpr(e.left);
        const rt = this.checkExpr(e.right, lt);
        const l = prune(lt);
        if (!(isPrim(l, "Integer") || isPrim(l, "Float") || isPrim(l, "String")) || !unify(l, rt)) {
          if (l.k !== "error" && prune(rt).k !== "error") this.err("E0333", `cannot order ${typeToString(lt)} and ${typeToString(rt)}`, e.span, isPrim(l, "Integer") || isPrim(l, "Float") ? "convert explicitly with .toFloat() or .toInteger()" : undefined);
        }
        e.operandType = l;
        return T.Boolean;
      }
      case "??": {
        const lt = prune(this.checkExpr(e.left, expected ? T.optional(expected) : undefined));
        if (lt.k !== "optional") {
          if (lt.k !== "error") this.err("E0334", `'??' expects an Optional on the left, found ${typeToString(lt)}`, e.left.span);
          this.checkExpr(e.right, expected);
          return T.Error;
        }
        this.expectType(lt.inner, e.right);
        return lt.inner;
      }
      default: {
        const exp = expected && (isPrim(expected, "Integer") || isPrim(expected, "Float") || isPrim(expected, "String")) ? expected : undefined;
        const lt = this.checkExpr(e.left, exp);
        const rt = this.checkExpr(e.right, lt);
        const t = this.arithType(e.op, lt, rt, e.span);
        e.operandType = t;
        return t;
      }
    }
  }

  // ---------- calls ----------
  private checkCall(e: A.Call, expected?: Type): Type {
    const callee = e.callee;
    if (callee.kind === "ident") {
      const b = this.scope.lookup(callee.name);
      if (!b && (callee.name === "Some" || callee.name === "Ok" || callee.name === "Err")) return this.checkVariant(e, callee.name, expected);
      if (b?.kind === "func") {
        e.target = { kind: "fn", sym: b } satisfies CallTarget;
        const typeArgs = callee.typeArgs?.map((t) => this.resolveType(t, this.ctx.typeParams));
        return this.applyFunc(e, b, new Map(), typeArgs, expected);
      }
      if (b?.kind === "class") return this.checkConstruct(e, b, callee, expected);
      if (b?.kind === "iface") { this.err("E0410", `cannot instantiate interface '${b.name}'`, callee.span); this.checkArgsLoose(e); return T.Error; }
    }
    if (callee.kind === "member") {
      const obj = callee.object;
      if (obj.kind === "ident") {
        const b = this.scope.lookup(obj.name);
        if (b?.kind === "namespace") {
          const m = b.members.get(callee.name);
          if (!m) { this.err("E0411", `namespace '${b.name}' has no member '${callee.name}'`, callee.span, this.suggest(callee.name, [...b.members.keys()])); this.checkArgsLoose(e); return T.Error; }
          if (m.kind === "func") {
            e.target = { kind: "fn", sym: m } satisfies CallTarget;
            const typeArgs = callee.typeArgs?.map((t) => this.resolveType(t, this.ctx.typeParams));
            return this.applyFunc(e, m, new Map(), typeArgs, expected);
          }
        }
      }
      if (!(obj.kind === "ident" && this.scope.lookup(obj.name)?.kind === "namespace")) {
        const ot = prune(this.checkExpr(obj));
        const r = this.checkMethodCall(e, callee, ot, expected);
        if (r) return r;
      }
    }
    // Generic closure call.
    const ft = prune(this.checkExpr(callee));
    if (ft.k === "func") {
      e.target = { kind: "closure" } satisfies CallTarget;
      if (e.args.length !== ft.params.length) {
        this.err("E0420", `expected ${ft.params.length} argument(s), got ${e.args.length}`, e.span);
      }
      e.args.forEach((a, i) => {
        const pt = ft.params[i];
        const at = this.checkExpr(a, pt);
        if (pt) this.expectAssignable(pt, at, a.span);
      });
      return ft.ret;
    }
    if (ft.k !== "error") this.err("E0421", `${typeToString(ft)} is not callable`, callee.span);
    this.checkArgsLoose(e);
    return T.Error;
  }

  private checkArgsLoose(e: A.Call) { for (const a of e.args) this.checkExpr(a); }

  private checkVariant(e: A.Call, tag: "Some" | "Ok" | "Err", expected?: Type): Type {
    e.target = { kind: "variant", tag } satisfies CallTarget;
    const exp = expected && prune(expected);
    if (tag === "Ok" && e.args.length === 0) {
      return T.result(T.Void, exp?.k === "result" ? exp.err : freshVar());
    }
    if (e.args.length !== 1) { this.err("E0420", `${tag} takes exactly one argument`, e.span); this.checkArgsLoose(e); return T.Error; }
    const arg = e.args[0];
    if (tag === "Some") {
      const inner = exp?.k === "optional" ? exp.inner : undefined;
      const t = this.checkExpr(arg, inner);
      if (inner) { this.expectAssignable(inner, t, arg.span); return T.optional(inner); }
      return T.optional(t);
    }
    if (tag === "Ok") {
      const ok = exp?.k === "result" ? exp.ok : undefined;
      const t = this.checkExpr(arg, ok);
      if (ok) this.expectAssignable(ok, t, arg.span);
      return T.result(ok ?? t, exp?.k === "result" ? exp.err : freshVar());
    }
    const errT = exp?.k === "result" ? exp.err : undefined;
    const t = this.checkExpr(arg, errT);
    if (errT) this.expectAssignable(errT, t, arg.span);
    return T.result(exp?.k === "result" ? exp.ok : freshVar(), errT ?? t);
  }

  private checkConstruct(e: A.Call, cls: ClassSym, callee: A.Ident, expected?: Type): Type {
    e.target = { kind: "construct", cls } satisfies CallTarget;
    const sub = new Map<number, Type>();
    const typeArgs = callee.typeArgs?.map((t) => this.resolveType(t, this.ctx.typeParams));
    if (typeArgs && typeArgs.length !== cls.typeParams.length) this.err("E0303", `'${cls.name}' expects ${cls.typeParams.length} type argument(s)`, callee.span);
    cls.typeParams.forEach((p, i) => sub.set(p.id, typeArgs?.[i] ?? freshVar()));
    const result: Type = { k: "class", sym: cls, args: cls.typeParams.map((p) => sub.get(p.id)!) };
    const exp = expected && prune(expected);
    if (exp?.k === "class" && exp.sym === cls) unify(result, exp);
    this.checkArgs(e, cls.init!, sub, `${cls.name}(...)`);
    this.checkInferable(result, e.span, `this ${cls.name}`);
    return result;
  }

  private checkMethodCall(e: A.Call, callee: A.Member, ot: Type, expected?: Type): Type | null {
    const name = callee.name;
    callee.ty = T.Error;
    switch (ot.k) {
      case "error": this.checkArgsLoose(e); return T.Error;
      case "class": {
        const ms = ot.sym.methods.get(name);
        if (ms) {
          e.target = { kind: "method", sym: ms } satisfies CallTarget;
          const sub = new Map<number, Type>();
          ot.sym.typeParams.forEach((p, i) => sub.set(p.id, ot.args[i]));
          return this.applyFunc(e, ms, sub, callee.typeArgs?.map((t) => this.resolveType(t, this.ctx.typeParams)), expected);
        }
        if (ot.sym.fields.some((f) => f.name === name)) return null; // closure stored in a field
        this.err("E0412", `'${ot.sym.name}' has no method '${name}'`, callee.span, this.suggest(name, [...ot.sym.methods.keys(), ...ot.sym.fields.map((f) => f.name)]));
        this.checkArgsLoose(e);
        return T.Error;
      }
      case "iface": return this.dynCall(e, callee, ot.sym, ot.args, expected);
      case "param": {
        const b = ot.bound && prune(ot.bound);
        if (b?.k === "iface") return this.dynCall(e, callee, b.sym, b.args, expected);
        this.err("E0413", `cannot call '${name}' on type parameter '${ot.name}' without a bound`, callee.span, `declare a bound, e.g. <${ot.name}: SomeInterface>`);
        this.checkArgsLoose(e);
        return T.Error;
      }
      case "func": return null;
      case "var": {
        this.err("E0310", `cannot call '${name}' on a value whose type is not yet known`, callee.span, "add a type annotation");
        this.checkArgsLoose(e);
        return T.Error;
      }
      default: {
        const key = this.extKey(ot);
        const ms = key ? this.extensions.get(key)?.get(name) : undefined;
        if (!ms) {
          this.err("E0412", `${typeToString(ot)} has no method '${name}'`, callee.span, this.suggest(name, key ? [...(this.extensions.get(key)?.keys() ?? [])] : []));
          this.checkArgsLoose(e);
          return T.Error;
        }
        e.target = { kind: "method", sym: ms } satisfies CallTarget;
        const sub = new Map<number, Type>();
        const selfT = (ms as FuncSym & { selfType?: Type }).selfType!;
        // bind receiver params by unifying the extension's self type with the actual receiver
        const fresh = new Map<number, Type>();
        for (const p of ms.receiverParams ?? []) fresh.set(p.id, freshVar());
        unify(substitute(selfT, fresh), ot);
        for (const [k, v] of fresh) sub.set(k, prune(v));
        return this.applyFunc(e, ms, sub, callee.typeArgs?.map((t) => this.resolveType(t, this.ctx.typeParams)), expected);
      }
    }
  }

  private dynCall(e: A.Call, callee: A.Member, iface: IfaceSym, args: Type[], expected?: Type): Type {
    const im = iface.methods.get(callee.name);
    if (!im) {
      this.err("E0412", `interface '${iface.name}' has no method '${callee.name}'`, callee.span, this.suggest(callee.name, [...iface.methods.keys()]));
      this.checkArgsLoose(e);
      return T.Error;
    }
    e.target = { kind: "dyn", name: callee.name } satisfies CallTarget;
    const sub = new Map<number, Type>();
    iface.typeParams.forEach((p, i) => sub.set(p.id, args[i]));
    for (const tp of im.typeParams) sub.set(tp.id, freshVar());
    const pseudo = { params: im.params, paramNames: im.paramNames } as FuncSym;
    this.checkArgs(e, pseudo, sub, callee.name);
    const ret = substitute(im.ret, sub);
    if (expected) unify(ret, expected);
    return im.isAsync ? T.task(ret) : ret;
  }

  private applyFunc(e: A.Call, sym: FuncSym, sub: Map<number, Type>, typeArgs: Type[] | undefined, expected?: Type): Type {
    if (typeArgs && typeArgs.length !== sym.typeParams.length) this.err("E0303", `'${sym.name}' expects ${sym.typeParams.length} type argument(s), got ${typeArgs.length}`, e.span);
    sym.typeParams.forEach((p, i) => sub.set(p.id, typeArgs?.[i] ?? freshVar()));
    let ret = substitute(sym.ret, sub);
    if (expected && !sym.isAsync) {
      const exp = prune(expected);
      // Propagate the expected type into generic results (e.g. let xs: List<String> = make()).
      if (containsUnbound(ret) && exp.k !== "iface") unify(ret, exp);
    }
    this.checkArgs(e, sym, sub, sym.name);
    for (const tp of sym.typeParams) {
      if (!tp.bound) continue;
      const actual = prune(sub.get(tp.id)!);
      const bound = substitute(tp.bound, sub);
      if (actual.k === "var" || actual.k === "error") continue;
      if (!this.assignable(bound, actual)) this.err("E0414", `${typeToString(actual)} does not implement ${typeToString(bound)} (required by '${sym.name}')`, e.span);
    }
    const reflectIdx = sym.native ? REFLECTIVE_NATIVES[sym.native] : undefined;
    if (reflectIdx !== undefined) {
      const rt = prune(sub.get(sym.typeParams[reflectIdx].id)!);
      const d = describeType(rt, { classIndex: () => 0 });
      if (isDescError(d)) this.err("E0340", `cannot decode into ${typeToString(rt)}: ${d.error}`, e.span, `name the target type, e.g. ${sym.qualified}<MyClass>(text)`);
      else e.reflect = rt;
    }
    ret = substitute(sym.ret, sub);
    return sym.isAsync ? T.task(ret) : ret;
  }

  private checkArgs(e: A.Call, sym: Pick<FuncSym, "params" | "paramNames">, sub: Map<number, Type>, what: string) {
    if (e.args.length !== sym.params.length) {
      this.err("E0420", `${what} expects ${sym.params.length} argument(s), got ${e.args.length}`, e.span,
        sym.params.length ? `parameters: ${sym.paramNames.map((n, i) => `${n}: ${typeToString(substitute(sym.params[i], sub))}`).join(", ")}` : undefined);
    }
    e.args.forEach((a, i) => {
      if (i >= sym.params.length) { this.checkExpr(a); return; }
      const pt = substitute(sym.params[i], sub);
      const at = this.checkExpr(a, pt);
      this.expectAssignable(pt, at, a.span);
    });
  }

  // ---------- member, index ----------
  private checkMember(e: A.Member): Type {
    const obj = e.object;
    if (obj.kind === "ident") {
      const b = this.scope.lookup(obj.name);
      if (b?.kind === "namespace") {
        const m = b.members.get(e.name);
        if (!m) { this.err("E0411", `namespace '${b.name}' has no member '${e.name}'`, e.span, this.suggest(e.name, [...b.members.keys()])); return T.Error; }
        if (m.kind === "global") { e.target = { kind: "global", sym: m } satisfies MemberTarget; return m.type; }
        this.err("E0450", `built-in function '${b.name}.${e.name}' cannot be used as a value in v0.1`, e.span, `call it: ${b.name}.${e.name}(...)`);
        return T.Error;
      }
    }
    const ot = prune(this.checkExpr(obj));
    if (ot.k === "class") {
      const f = ot.sym.fields.find((x) => x.name === e.name);
      if (f) {
        e.target = { kind: "field", index: f.index, cls: ot.sym } satisfies MemberTarget;
        const sub = new Map<number, Type>();
        ot.sym.typeParams.forEach((p, i) => sub.set(p.id, ot.args[i]));
        return substitute(f.type, sub);
      }
      if (ot.sym.methods.has(e.name)) { this.err("E0415", `method '${e.name}' must be called: ${e.name}(...)`, e.span, `to pass it as a value, wrap it in fn(...) => obj.${e.name}(...)`); return T.Error; }
      this.err("E0412", `'${ot.sym.name}' has no field '${e.name}'`, e.span, this.suggest(e.name, ot.sym.fields.map((f) => f.name)));
      return T.Error;
    }
    if (ot.k === "error") return T.Error;
    const key = this.extKey(ot);
    if (key && this.extensions.get(key)?.has(e.name)) {
      this.err("E0415", `method '${e.name}' must be called: ${e.name}()`, e.span);
      return T.Error;
    }
    this.err("E0412", `${typeToString(ot)} has no member '${e.name}'`, e.span);
    return T.Error;
  }

  private checkIndex(e: A.Index): Type {
    const ot = prune(this.checkExpr(e.object));
    switch (ot.k) {
      case "list": e.target = "list" satisfies IndexTarget; this.expectType(T.Integer, e.index); return ot.elem;
      case "map": e.target = "map" satisfies IndexTarget; this.expectType(ot.key, e.index); return ot.value;
      case "prim":
        if (ot.name === "String") { e.target = "string" satisfies IndexTarget; this.expectType(T.Integer, e.index); return T.String; }
        break;
      case "error": this.checkExpr(e.index); return T.Error;
    }
    this.err("E0416", `cannot index into ${typeToString(ot)}`, e.span);
    this.checkExpr(e.index);
    return T.Error;
  }

  // ---------- lambda ----------
  private checkLambda(e: A.Lambda, expected?: Type): Type {
    const exp = expected && prune(expected);
    const expFn = exp?.k === "func" && exp.params.length === e.params.length ? exp : undefined;
    const paramTypes = e.params.map((p, i) => {
      if (p.type) return this.resolveType(p.type, this.ctx.typeParams);
      const fromExp = expFn ? prune(expFn.params[i]) : undefined;
      if (!fromExp) { this.err("E0206", `cannot infer the type of parameter '${p.name}'`, p.span, `annotate it: ${p.name}: Type`); return T.Error; }
      return fromExp;
    });
    const declaredRet = e.ret ? this.resolveType(e.ret, this.ctx.typeParams) : undefined;
    const retType: Type = declaredRet ?? (expFn ? expFn.ret : freshVar());
    const ctx = new FnContext("<lambda>", "lambda", this.ctx, retType, false, this.ctx.typeParams, this.ctx.moduleId, this.ctx.selfClass);
    const saveCtx = this.ctx, saveScope = this.scope;
    this.ctx = ctx;
    this.scope = new Scope(this.scope);
    const params = e.params.map((p, i) => {
      const ls = ctx.newLocal(p.name, paramTypes[i], false, p.span);
      this.define(this.scope, p.name, ls, p.span);
      return ls;
    });
    if (e.body.kind === "block") {
      this.checkBlock(e.body, false);
      const r = prune(retType);
      if (r.k === "var") unify(r, T.Void);
      if (!isPrim(retType, "Void") && !this.blockReturns(e.body)) this.err("E0501", `lambda must return a value of type ${typeToString(retType)} on every path`, e.span);
    } else {
      const bt = this.checkExpr(e.body, retType);
      if (!isPrim(bt, "Void") || !isPrim(retType, "Void")) this.expectAssignable(retType, bt, e.body.span);
    }
    this.finishCtx(ctx);
    this.ctx = saveCtx; this.scope = saveScope;
    e.info = { ctx, params } satisfies LambdaInfo;
    return T.func(paramTypes, retType);
  }

  // ---------- match ----------
  private checkMatch(e: A.MatchExpr, expected?: Type): Type {
    const st = this.checkExpr(e.subject);
    e.hidden = this.ctx.hidden("match");
    let result: Type | undefined = e.asStatement ? undefined : expected;
    let resultVar: Type | undefined;
    let allNever = true;
    for (const arm of e.arms) {
      const save = this.scope;
      this.scope = new Scope(this.scope);
      this.checkPattern(arm.pattern, st);
      let at: Type;
      if (arm.body.kind === "block") {
        this.checkBlock(arm.body, false);
        arm.bodyAlwaysReturns = this.blockReturns(arm.body);
        at = arm.bodyAlwaysReturns ? T.Never : T.Void;
      } else {
        at = this.checkExpr(arm.body as A.Expr, e.asStatement ? undefined : (result ?? resultVar));
      }
      this.scope = save;
      if (isPrim(at, "Never")) continue;
      allNever = false;
      if (e.asStatement) continue;
      if (result) this.expectAssignable(result, at, arm.body.span);
      else if (resultVar) {
        if (!unify(resultVar, at)) this.err("E0602", `match arms have different types: ${typeToString(resultVar)} and ${typeToString(at)}`, arm.body.span);
      } else resultVar = at;
    }
    if (!this.matchExhaustive(e.arms.map((a) => a.pattern), st)) {
      const t = prune(st);
      const hint = t.k === "optional" ? "handle both Some(x) and None, or add _ =>"
        : t.k === "result" ? "handle both Ok(x) and Err(e), or add _ =>"
          : isPrim(t, "Boolean") ? "handle both true and false, or add _ =>" : "add a catch-all arm: _ => ...";
      this.err("E0601", `match is not exhaustive for type ${typeToString(st)}`, e.span, hint);
    }
    if (e.asStatement) return T.Void;
    if (allNever) return T.Never;
    return result ?? resultVar ?? T.Void;
  }

  private checkPattern(p: A.Pattern, t: Type) {
    const pt = prune(t);
    switch (p.kind) {
      case "wildcard": return;
      case "bind": {
        const sym = this.ctx.newLocal(p.name, t, false, p.span);
        p.sym = sym;
        this.define(this.scope, p.name, sym, p.span);
        return;
      }
      case "literal": {
        const lt = this.checkExpr(p.value);
        if (!unify(t, lt) && pt.k !== "error") this.err("E0603", `pattern of type ${typeToString(lt)} cannot match ${typeToString(t)}`, p.span);
        return;
      }
      case "none":
        if (pt.k !== "optional" && pt.k !== "error" && !unify(pt, T.optional(freshVar()))) this.err("E0603", `None cannot match ${typeToString(t)}`, p.span);
        return;
      case "variant": {
        if (p.tag === "Some") {
          if (pt.k === "var") unify(pt, T.optional(freshVar()));
          const q = prune(pt);
          if (q.k !== "optional") { if (q.k !== "error") this.err("E0603", `Some(...) cannot match ${typeToString(t)}`, p.span); this.checkPattern(p.inner, T.Error); return; }
          this.checkPattern(p.inner, q.inner);
        } else {
          if (pt.k === "var") unify(pt, T.result(freshVar(), freshVar()));
          const q = prune(pt);
          if (q.k !== "result") { if (q.k !== "error") this.err("E0603", `${p.tag}(...) cannot match ${typeToString(t)}`, p.span); this.checkPattern(p.inner, T.Error); return; }
          this.checkPattern(p.inner, p.tag === "Ok" ? q.ok : q.err);
        }
      }
    }
  }

  private matchExhaustive(pats: A.Pattern[], t: Type): boolean {
    const irrefutable = (p: A.Pattern) => p.kind === "wildcard" || p.kind === "bind";
    if (pats.some(irrefutable)) return true;
    const pt = prune(t);
    if (pt.k === "error") return true;
    const inner = (tag: string) => pats.filter((p) => p.kind === "variant" && p.tag === tag).map((p) => (p as { inner: A.Pattern }).inner);
    if (pt.k === "optional") {
      const somes = inner("Some");
      return pats.some((p) => p.kind === "none") && somes.length > 0 && this.matchExhaustive(somes, pt.inner);
    }
    if (pt.k === "result") {
      const oks = inner("Ok"), errs = inner("Err");
      return oks.length > 0 && errs.length > 0 && this.matchExhaustive(oks, pt.ok) && this.matchExhaustive(errs, pt.err);
    }
    if (isPrim(pt, "Boolean")) {
      const vals = new Set(pats.filter((p) => p.kind === "literal" && p.value.kind === "bool").map((p) => ((p as { value: A.BoolLit }).value.value)));
      return vals.has(true) && vals.has(false);
    }
    return false;
  }

  // =====================================================================
  // Helpers
  // =====================================================================
  private expectType(t: Type, e: A.Expr) {
    const at = this.checkExpr(e, t);
    this.expectAssignable(t, at, e.span);
  }

  assignable(expected: Type, actual: Type): boolean {
    const e = prune(expected), a = prune(actual);
    if (isPrim(a, "Never") || a.k === "error" || e.k === "error") return true;
    if (e.k === "iface") {
      if (a.k === "class") {
        const sub = new Map<number, Type>();
        a.sym.typeParams.forEach((p, i) => sub.set(p.id, a.args[i]));
        return a.sym.implements.some((it) => unify(substitute(it, sub), e));
      }
      if (a.k === "param" && a.bound) return unify(a.bound, e);
    }
    return unify(e, a);
  }

  private expectAssignable(expected: Type, actual: Type, span: Span) {
    if (this.assignable(expected, actual)) return;
    const e = prune(expected), a = prune(actual);
    let hint: string | undefined;
    if (isPrim(e, "Float") && isPrim(a, "Integer")) hint = "write a Float literal like 1.0, or convert with .toFloat()";
    else if (isPrim(e, "Integer") && isPrim(a, "Float")) hint = "convert with .toInteger() (truncates)";
    else if (isPrim(e, "String")) hint = "convert with .toString() or use interpolation \"${value}\"";
    else if (e.k === "optional" && unify(e.inner, a)) hint = "wrap the value: Some(value)";
    else if (e.k === "iface" && a.k === "class") hint = `add 'implements ${e.sym.name}' to class ${a.sym.name}`;
    this.err("E0301", `type mismatch: expected ${typeToString(e)}, found ${typeToString(a)}`, span, hint);
  }

  blockReturns(b: A.Block): boolean {
    return b.stmts.some((s) => this.stmtReturns(s));
  }

  private stmtReturns(s: A.Stmt): boolean {
    switch (s.kind) {
      case "return": return true;
      case "block": return this.blockReturns(s);
      case "if": return !!s.else && this.blockReturns(s.then) && (s.else.kind === "if" ? this.stmtReturns(s.else) : this.blockReturns(s.else));
      case "expr":
        if (s.expr.ty && isPrim(s.expr.ty, "Never")) return true;
        if (s.expr.kind === "match") return s.expr.arms.every((a) => (a.body.kind === "block" ? a.bodyAlwaysReturns : a.body.ty && isPrim(a.body.ty, "Never")));
        return false;
      case "while": return s.cond.kind === "bool" && s.cond.value && !this.containsBreak(s.body);
      default: return false;
    }
  }

  private containsBreak(b: A.Block): boolean {
    const visit = (s: A.Stmt): boolean => {
      switch (s.kind) {
        case "break": return true;
        case "block": return s.stmts.some(visit);
        case "if": return visit(s.then) || (!!s.else && visit(s.else));
        default: return false; // nested loops own their breaks
      }
    };
    return b.stmts.some(visit);
  }

  private suggest(name: string, candidates: string[]): string | undefined {
    let best: string | undefined, bestD = Infinity;
    for (const c of new Set(candidates)) {
      if (c.startsWith("<")) continue;
      const d = levenshtein(name.toLowerCase(), c.toLowerCase());
      if (d < bestD) { bestD = d; best = c; }
    }
    return best && bestD <= Math.max(1, Math.floor(name.length / 3)) ? `did you mean '${best}'?` : undefined;
  }
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
