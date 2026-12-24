// Runtime value representation for the OUMUA VM.
//   Integer -> bigint (checked 64-bit)   Float -> number   String -> string   Boolean -> boolean
//   Void -> null   List -> Array   Map -> Map   Set -> Set   Optional/Result -> wrapper objects
import type { BcClass } from "../bytecode.js";

export type Value =
  | bigint | number | string | boolean | null
  | Value[] | Map<Value, Value> | Set<Value>
  | OSome | ONone | OOk | OErr | OObject | OClosure | OTask | Cell;

export class OSome { constructor(public value: Value) {} }
export class ONone { private constructor() {} static readonly instance = new ONone(); }
export const NONE = ONone.instance;
export class OOk { constructor(public value: Value) {} }
export class OErr { constructor(public value: Value) {} }
export class Cell { constructor(public v: Value) {} }
export class OObject { constructor(public cls: BcClass, public fields: Value[]) {} }
export class OClosure { constructor(public fn: number, public cells: Cell[], public name: string) {} }

/** Marker for uninitialised globals and fields. Never visible to programs. */
export const UNINIT = Symbol("uninit") as unknown as Value;

export class OumuaPanic extends Error {
  trace: string[] = [];
  constructor(message: string) { super(message); }
}

export const INT_MIN = -(2n ** 63n);
export const INT_MAX = 2n ** 63n - 1n;

export function checkInt(v: bigint): bigint {
  if (v > INT_MAX || v < INT_MIN) throw new OumuaPanic("integer overflow");
  return v;
}

export function formatFloat(n: number): string {
  if (Number.isNaN(n)) return "NaN";
  if (n === Infinity) return "Infinity";
  if (n === -Infinity) return "-Infinity";
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return (Object.is(n, -0) ? "-0" : String(n)) + ".0";
  return String(n);
}

export function stringify(v: Value, nested = false): string {
  switch (typeof v) {
    case "bigint": return v.toString();
    case "number": return formatFloat(v);
    case "string": return nested ? JSON.stringify(v) : v;
    case "boolean": return v ? "true" : "false";
  }
  if (v === null) return "void";
  if (Array.isArray(v)) return `[${v.map((x) => stringify(x, true)).join(", ")}]`;
  if (v instanceof Map) return `{${[...v].map(([k, x]) => `${stringify(k, true)}: ${stringify(x, true)}`).join(", ")}}`;
  if (v instanceof Set) return `#{${[...v].map((x) => stringify(x, true)).join(", ")}}`;
  if (v instanceof OSome) return `Some(${stringify(v.value, true)})`;
  if (v === NONE) return "None";
  if (v instanceof OOk) return v.value === null ? "Ok()" : `Ok(${stringify(v.value, true)})`;
  if (v instanceof OErr) return `Err(${stringify(v.value, true)})`;
  if (v instanceof OObject) {
    if (v.cls.fields.length === 0) return `${v.cls.name} {}`;
    return `${v.cls.name} { ${v.cls.fields.map((f, i) => `${f}: ${v.fields[i] === UNINIT ? "<uninitialized>" : stringify(v.fields[i], true)}`).join(", ")} }`;
  }
  if (v instanceof OClosure) return `<function ${v.name}>`;
  if (v instanceof OTask) return `<task ${v.done ? "done" : "pending"}>`;
  return "<value>";
}

export function valuesEqual(a: Value, b: Value): boolean {
  if (a === b) return typeof a !== "number" || !Number.isNaN(a);
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!valuesEqual(a[i], b[i])) return false;
    return true;
  }
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false;
    for (const [k, v] of a) { if (!b.has(k) || !valuesEqual(v, b.get(k)!)) return false; }
    return true;
  }
  if (a instanceof Set) {
    if (!(b instanceof Set) || a.size !== b.size) return false;
    for (const k of a) if (!b.has(k)) return false;
    return true;
  }
  if (a instanceof OSome) return b instanceof OSome && valuesEqual(a.value, b.value);
  if (a instanceof OOk) return b instanceof OOk && valuesEqual(a.value, b.value);
  if (a instanceof OErr) return b instanceof OErr && valuesEqual(a.value, b.value);
  return false; // objects, closures, tasks: identity only
}

/** JSON encoding of OUMUA values (json.stringify). */
export function toJson(v: Value): unknown {
  if (typeof v === "bigint") return v >= -(2n ** 53n) && v <= 2n ** 53n ? Number(v) : v.toString();
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" || typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return v.map(toJson);
  if (v instanceof Set) return [...v].map(toJson);
  if (v instanceof Map) {
    const o: Record<string, unknown> = {};
    for (const [k, x] of v) o[typeof k === "string" ? k : stringify(k)] = toJson(x);
    return o;
  }
  if (v instanceof OSome) return toJson(v.value);
  if (v === NONE) return null;
  if (v instanceof OOk) return { ok: toJson(v.value) };
  if (v instanceof OErr) return { err: toJson(v.value) };
  if (v instanceof OObject) {
    const o: Record<string, unknown> = {};
    v.cls.fields.forEach((f, i) => { o[f] = toJson(v.fields[i]); });
    return o;
  }
  return null;
}

// ---------- Tasks ----------
export class OTask {
  done = false;
  value: Value = null;
  waiters: unknown[] = []; // Fiber[]
  /** host-side listeners (resolved when the task completes) */
  listeners: ((v: Value) => void)[] = [];
  constructor(public name: string) {}
}
