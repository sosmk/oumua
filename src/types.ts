// OUMUA type representation, unification and printing.
import type * as A from "./ast.js";

export type PrimName = "Integer" | "Float" | "String" | "Boolean" | "Void" | "Never";

export type Type =
  | { k: "prim"; name: PrimName }
  | { k: "list"; elem: Type }
  | { k: "map"; key: Type; value: Type }
  | { k: "set"; elem: Type }
  | { k: "optional"; inner: Type }
  | { k: "result"; ok: Type; err: Type }
  | { k: "task"; inner: Type }
  | { k: "func"; params: Type[]; ret: Type }
  | { k: "class"; sym: ClassSym; args: Type[] }
  | { k: "iface"; sym: IfaceSym; args: Type[] }
  | ParamType
  | VarType
  | { k: "error" };

export interface ParamType { k: "param"; name: string; id: number; bound?: Type }
export interface VarType { k: "var"; id: number; ref?: Type }

// ---------- Symbols ----------
export interface FuncSym {
  kind: "func";
  name: string;
  qualified: string; // for diagnostics / bytecode names
  typeParams: ParamType[];
  params: Type[];
  paramNames: string[];
  ret: Type; // declared return (inner type for async)
  isAsync: boolean;
  native?: string; // native binding name
  decl?: A.FunctionDecl;
  owner?: ClassSym; // methods
  receiverParams?: ParamType[]; // extension methods on generic builtins
  hasSelf: boolean;
  moduleId: number;
  ctx?: unknown; // FnContext, set when body is checked
  aiDecl?: A.AiDecl; // set for `ai task` / `ai agent`
  aiOutput?: Type; // declared output type T of an AI declaration
}

export interface FieldSym { name: string; type: Type; mutable: boolean; index: number; hasDefault: boolean; decl: A.FieldDecl }

export interface ClassSym {
  kind: "class";
  name: string;
  typeParams: ParamType[];
  fields: FieldSym[];
  methods: Map<string, FuncSym>;
  init?: FuncSym;
  implements: Type[];
  decl: A.ClassDecl;
  moduleId: number;
}

export interface IfaceMethod { name: string; typeParams: ParamType[]; params: Type[]; paramNames: string[]; ret: Type; isAsync: boolean }

export interface IfaceSym {
  kind: "iface";
  name: string;
  typeParams: ParamType[];
  methods: Map<string, IfaceMethod>;
  decl: A.InterfaceDecl;
}

// ---------- constructors ----------
export const T = {
  Integer: { k: "prim", name: "Integer" } as Type,
  Float: { k: "prim", name: "Float" } as Type,
  String: { k: "prim", name: "String" } as Type,
  Boolean: { k: "prim", name: "Boolean" } as Type,
  Void: { k: "prim", name: "Void" } as Type,
  Never: { k: "prim", name: "Never" } as Type,
  Error: { k: "error" } as Type,
  list: (elem: Type): Type => ({ k: "list", elem }),
  map: (key: Type, value: Type): Type => ({ k: "map", key, value }),
  set: (elem: Type): Type => ({ k: "set", elem }),
  optional: (inner: Type): Type => ({ k: "optional", inner }),
  result: (ok: Type, err: Type): Type => ({ k: "result", ok, err }),
  task: (inner: Type): Type => ({ k: "task", inner }),
  func: (params: Type[], ret: Type): Type => ({ k: "func", params, ret }),
};

let nextVarId = 1;
let nextParamId = 1;
export function freshVar(): VarType { return { k: "var", id: nextVarId++ }; }
export function freshParam(name: string, bound?: Type): ParamType { return { k: "param", name, id: nextParamId++, bound }; }

export function prune(t: Type): Type {
  while (t.k === "var" && t.ref) t = t.ref;
  return t;
}

export function isPrim(t: Type, name: PrimName): boolean {
  t = prune(t);
  return t.k === "prim" && t.name === name;
}

export function isHashable(t: Type): boolean {
  t = prune(t);
  return t.k === "prim" && (t.name === "Integer" || t.name === "Float" || t.name === "String" || t.name === "Boolean");
}

export function containsUnbound(t: Type): boolean {
  t = prune(t);
  switch (t.k) {
    case "var": return true;
    case "list": case "set": return containsUnbound(t.elem);
    case "map": return containsUnbound(t.key) || containsUnbound(t.value);
    case "optional": case "task": return containsUnbound(t.inner);
    case "result": return containsUnbound(t.ok) || containsUnbound(t.err);
    case "func": return t.params.some(containsUnbound) || containsUnbound(t.ret);
    case "class": case "iface": return t.args.some(containsUnbound);
    default: return false;
  }
}

export function occurs(v: VarType, t: Type): boolean {
  t = prune(t);
  if (t === v) return true;
  switch (t.k) {
    case "list": case "set": return occurs(v, t.elem);
    case "map": return occurs(v, t.key) || occurs(v, t.value);
    case "optional": case "task": return occurs(v, t.inner);
    case "result": return occurs(v, t.ok) || occurs(v, t.err);
    case "func": return t.params.some((p) => occurs(v, p)) || occurs(v, t.ret);
    case "class": case "iface": return t.args.some((a) => occurs(v, a));
    default: return false;
  }
}

/** Unify two types, binding inference variables. Undoes partial bindings on failure. */
export function unify(a: Type, b: Type): boolean {
  const trail: VarType[] = [];
  const ok = unifyInner(a, b, trail);
  if (!ok) for (const v of trail) v.ref = undefined;
  return ok;
}

function unifyInner(a: Type, b: Type, trail: VarType[]): boolean {
  a = prune(a); b = prune(b);
  if (a === b) return true;
  if (a.k === "error" || b.k === "error") return true;
  if (a.k === "var") {
    if (occurs(a, b)) return false;
    a.ref = b; trail.push(a); return true;
  }
  if (b.k === "var") return unifyInner(b, a, trail);
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "prim": return a.name === (b as typeof a).name;
    case "list": case "set": return unifyInner(a.elem, (b as typeof a).elem, trail);
    case "map": { const bb = b as typeof a; return unifyInner(a.key, bb.key, trail) && unifyInner(a.value, bb.value, trail); }
    case "optional": case "task": return unifyInner(a.inner, (b as typeof a).inner, trail);
    case "result": { const bb = b as typeof a; return unifyInner(a.ok, bb.ok, trail) && unifyInner(a.err, bb.err, trail); }
    case "func": {
      const bb = b as typeof a;
      if (a.params.length !== bb.params.length) return false;
      return a.params.every((p, i) => unifyInner(p, bb.params[i], trail)) && unifyInner(a.ret, bb.ret, trail);
    }
    case "class": case "iface": {
      const bb = b as typeof a;
      if (a.sym !== bb.sym) return false;
      return a.args.every((x, i) => unifyInner(x, bb.args[i], trail));
    }
    case "param": return a.id === (b as ParamType).id;
  }
  return false;
}

export function substitute(t: Type, m: Map<number, Type>): Type {
  if (m.size === 0) return t;
  t = prune(t);
  switch (t.k) {
    case "param": return m.get(t.id) ?? t;
    case "list": return T.list(substitute(t.elem, m));
    case "set": return T.set(substitute(t.elem, m));
    case "map": return T.map(substitute(t.key, m), substitute(t.value, m));
    case "optional": return T.optional(substitute(t.inner, m));
    case "task": return T.task(substitute(t.inner, m));
    case "result": return T.result(substitute(t.ok, m), substitute(t.err, m));
    case "func": return T.func(t.params.map((p) => substitute(p, m)), substitute(t.ret, m));
    case "class": return { k: "class", sym: t.sym, args: t.args.map((a) => substitute(a, m)) };
    case "iface": return { k: "iface", sym: t.sym, args: t.args.map((a) => substitute(a, m)) };
    default: return t;
  }
}

export function typeToString(t: Type): string {
  t = prune(t);
  switch (t.k) {
    case "prim": return t.name;
    case "list": return `List<${typeToString(t.elem)}>`;
    case "set": return `Set<${typeToString(t.elem)}>`;
    case "map": return `Map<${typeToString(t.key)}, ${typeToString(t.value)}>`;
    case "optional": return `${typeToString(t.inner)}?`;
    case "result": return `Result<${typeToString(t.ok)}, ${typeToString(t.err)}>`;
    case "task": return `Task<${typeToString(t.inner)}>`;
    case "func": return `(${t.params.map(typeToString).join(", ")}) -> ${typeToString(t.ret)}`;
    case "class": case "iface": return t.args.length ? `${t.sym.name}<${t.args.map(typeToString).join(", ")}>` : t.sym.name;
    case "param": return t.name;
    case "var": return "_";
    case "error": return "<error>";
  }
}
