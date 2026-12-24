// Compile-time: convert checked types into runtime descriptors (see runtime/typedesc.ts).
import type { Desc } from "./runtime/typedesc.js";
import { ClassSym, prune, Type, typeToString } from "./types.js";

export interface DescribeContext {
  classIndex(c: ClassSym): number;
  /** class type parameters in scope (for BcClass.fieldTypes) mapped to their position */
  params?: Map<number, number>;
}

/** Returns a descriptor, or a string explaining why the type cannot be described. */
export function describeType(t: Type, ctx: DescribeContext, seen = new Set<ClassSym>()): Desc | { error: string } {
  t = prune(t);
  const sub = (x: Type) => describeType(x, ctx, seen);
  const bad = (r: Desc | { error: string }): r is { error: string } => typeof r === "object" && !Array.isArray(r);
  switch (t.k) {
    case "prim":
      switch (t.name) {
        case "Integer": return "i";
        case "Float": return "f";
        case "String": return "s";
        case "Boolean": return "b";
        case "Void": return "v";
        default: return { error: "Never has no values" };
      }
    case "list": case "set": case "optional": {
      const inner = sub(t.k === "optional" ? t.inner : t.elem);
      if (bad(inner)) return inner;
      return [t.k === "list" ? "l" : t.k === "set" ? "S" : "o", inner] as Desc;
    }
    case "map": case "result": {
      const a = sub(t.k === "map" ? t.key : t.ok), b = sub(t.k === "map" ? t.value : t.err);
      if (bad(a)) return a;
      if (bad(b)) return b;
      return [t.k === "map" ? "m" : "r", a, b] as Desc;
    }
    case "class": {
      // Field decodability is checked once per class (recursion through fields is allowed).
      if (!seen.has(t.sym)) {
        seen.add(t.sym);
        const pm = new Map<number, number>(t.sym.typeParams.map((p, i) => [p.id, i]));
        for (const f of t.sym.fields) {
          const r = describeType(f.type, { classIndex: ctx.classIndex, params: pm }, seen);
          if (bad(r)) return { error: `field '${f.name}' of ${t.sym.name}: ${r.error}` };
        }
      }
      const args: Desc[] = [];
      for (const a of t.args) { const r = sub(a); if (bad(r)) return r; args.push(r); }
      return ["c", ctx.classIndex(t.sym), args];
    }
    case "param": {
      const i = ctx.params?.get(t.id);
      if (i !== undefined) return ["p", i];
      return { error: `generic type parameter ${t.name} is not known at compile time` };
    }
    case "func": return { error: "functions cannot be serialised" };
    case "task": return { error: "tasks cannot be serialised" };
    case "iface": return { error: `interface ${t.sym.name} has no fields to decode into; use a class` };
    case "var": return { error: "the type is not known; add a type argument" };
    case "error": return "v";
  }
  return { error: `unsupported type ${typeToString(t)}` };
}

export function isDescError(d: Desc | { error: string }): d is { error: string } {
  return typeof d === "object" && !Array.isArray(d);
}
