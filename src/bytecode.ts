// OUMUA bytecode: opcode table, assembler (IR -> bytecode), and the binary .oumb format.
import { AiSpec, DebugVar, IRFunction, IRProgram, Label, Op } from "./ir.js";
import type { ClassSym } from "./types.js";
import type { Desc } from "./runtime/typedesc.js";
import { describeType, isDescError } from "./describe.js";

/** Current format version written by `serialize`. */
export const BYTECODE_VERSION = 2;
/** Versions this VM can load. v1 = Phase 1 (no field types, no debug info). */
export const SUPPORTED_BYTECODE_VERSIONS = [1, 2];

export enum OpCode {
  NOP = 0, CONST, NIL, TRUE, FALSE, POP, DUP, DUP2,
  LOAD_LOCAL = 10, STORE_LOCAL, LOAD_GLOBAL, STORE_GLOBAL, BOX, LOAD_CELL, STORE_CELL, LOAD_UPVAL, STORE_UPVAL,
  ADD_I = 20, SUB_I, MUL_I, DIV_I, MOD_I, NEG_I, ADD_F, SUB_F, MUL_F, DIV_F, MOD_F, NEG_F,
  CONCAT = 35, EQ, NE, LT, LE, GT, GE, NOT,
  JUMP = 45, JUMP_IF_FALSE, JUMP_IF_TRUE,
  CALL = 50, CALL_NATIVE, CALL_CLOSURE, CALL_METHOD, RETURN, CLOSURE,
  NEW_LIST = 60, NEW_MAP, NEW_SET, INDEX_GET, INDEX_SET, NEW_OBJECT, GET_FIELD, SET_FIELD,
  SOME = 70, NONE, OK, ERR, IS_SOME, IS_OK, UNWRAP,
  STRINGIFY = 80, ITER_ARRAY, LEN, ARRAY_GET, AWAIT,
}

/** Number of fixed operands per opcode. CLOSURE additionally has 2*n trailing operands. */
export const OPERAND_COUNT: Record<number, number> = {
  [OpCode.CONST]: 1, [OpCode.LOAD_LOCAL]: 1, [OpCode.STORE_LOCAL]: 1, [OpCode.LOAD_GLOBAL]: 1, [OpCode.STORE_GLOBAL]: 1,
  [OpCode.BOX]: 1, [OpCode.LOAD_CELL]: 1, [OpCode.STORE_CELL]: 1, [OpCode.LOAD_UPVAL]: 1, [OpCode.STORE_UPVAL]: 1,
  [OpCode.JUMP]: 1, [OpCode.JUMP_IF_FALSE]: 1, [OpCode.JUMP_IF_TRUE]: 1,
  [OpCode.CALL]: 2, [OpCode.CALL_NATIVE]: 2, [OpCode.CALL_CLOSURE]: 1, [OpCode.CALL_METHOD]: 2, [OpCode.CLOSURE]: 2,
  [OpCode.NEW_LIST]: 1, [OpCode.NEW_MAP]: 1, [OpCode.NEW_SET]: 1, [OpCode.NEW_OBJECT]: 1, [OpCode.GET_FIELD]: 1, [OpCode.SET_FIELD]: 1,
};

export type Constant = bigint | number | string;

export interface BcFunction {
  name: string;
  file: number; // index into files
  arity: number;
  nlocals: number;
  isAsync: boolean;
  code: Int32Array;
  lines: Int32Array; // source line for each code word
  debug?: FunctionDebugInfo; // absent in stripped (release) builds and in v1 files
}

/** A named local variable and the code range [start, end) in which it is in scope. */
export interface DebugLocal { name: string; slot: number; start: number; end: number }
export interface FunctionDebugInfo { locals: DebugLocal[]; upvals: string[] }

export interface BcClass { name: string; fields: string[]; methods: Map<string, number>; init: number; fieldTypes?: Desc[] }

export interface BcProgram {
  version: number;
  constants: Constant[];
  natives: string[];
  files: string[];
  classes: BcClass[];
  functions: BcFunction[];
  globals: string[];
  entry: number;
  tests: { name: string; file: number; fn: number }[];
}

// =====================================================================
// Assembler
// =====================================================================
export interface AssembleOptions { /** include variable debug info (default true); release builds strip it */ debugInfo?: boolean }

export function assemble(ir: IRProgram, opts: AssembleOptions = {}): BcProgram {
  const constants: Constant[] = [];
  const constIndex = new Map<string, number>();
  const natives: string[] = [];
  const nativeIndex = new Map<string, number>();
  const files: string[] = [];
  const fileIndex = new Map<string, number>();
  const classIndex = new Map<ClassSym, number>(ir.classes.map((c, i) => [c, i]));

  const constOf = (v: Constant): number => {
    const key = `${typeof v}:${typeof v === "number" && Object.is(v, -0) ? "-0" : String(v)}`;
    let i = constIndex.get(key);
    if (i === undefined) { i = constants.length; constants.push(v); constIndex.set(key, i); }
    return i;
  };
  const nativeOf = (name: string): number => {
    let i = nativeIndex.get(name);
    if (i === undefined) { i = natives.length; natives.push(name); nativeIndex.set(name, i); }
    return i;
  };
  const fileOf = (name: string): number => {
    let i = fileIndex.get(name);
    if (i === undefined) { i = files.length; files.push(name); fileIndex.set(name, i); }
    return i;
  };

  // Leave out standard-library functions the program never uses, so small programs stay small.
  const used = new Set<IRFunction>(), todo: IRFunction[] = [ir.entry, ...ir.functions.filter((f) => f.file !== "<std>"), ...ir.classInits.values(), ...[...ir.classMethods.values()].flatMap((m) => [...m.values()])];
  for (let f = todo.pop(); f; f = todo.pop()) {
    if (used.has(f)) continue;
    used.add(f);
    for (const { op, args: [a] } of f.code) if (op === "CALL" || op === "CLOSURE") todo.push(a as IRFunction); else if (a instanceof AiSpec) todo.push(...a.spec.tools.map((t) => t.fn));
  }
  const kept = ir.functions.filter((f) => used.has(f));
  const idOf = new Map(kept.map((f, i) => [f, i]));
  const functions = kept.map((f) => assembleFunction(f));

  function assembleFunction(f: IRFunction): BcFunction {
    // Pass 1: label offsets.
    const offsets = new Map<Label, number>();
    let pc = 0;
    const starts = new Map<DebugVar, number>(), ends = new Map<DebugVar, number>();
    for (const ins of f.code) {
      if (ins.op === "LABEL") { offsets.set(ins.args[0] as Label, pc); continue; }
      if (ins.op === "DBG_START") { const v = ins.args[0] as DebugVar; if (!starts.has(v)) starts.set(v, pc); continue; }
      if (ins.op === "DBG_END") { const v = ins.args[0] as DebugVar; ends.set(v, Math.max(ends.get(v) ?? 0, pc)); continue; }
      pc += 1 + operandWords(ins.op, ins.args);
    }
    const codeLen = pc;
    const code = new Int32Array(pc);
    const lines = new Int32Array(pc);
    pc = 0;
    for (const ins of f.code) {
      if (ins.op === "LABEL" || ins.op === "DBG_START" || ins.op === "DBG_END") continue;
      const start = pc;
      const opc = OpCode[ins.op as keyof typeof OpCode];
      if (opc === undefined) throw new Error(`internal: unknown op ${ins.op}`);
      code[pc++] = opc;
      switch (ins.op) {
        case "CONST": { const c = ins.args[0]; code[pc++] = constOf(c instanceof AiSpec ? c.json((fn) => idOf.get(fn)!) : c as Constant); break; }
        case "JUMP": case "JUMP_IF_FALSE": case "JUMP_IF_TRUE": code[pc++] = offsets.get(ins.args[0] as Label)!; break;
        case "CALL": code[pc++] = idOf.get(ins.args[0] as IRFunction)!; code[pc++] = ins.args[1] as number; break;
        case "CALL_NATIVE": code[pc++] = nativeOf(ins.args[0] as string); code[pc++] = ins.args[1] as number; break;
        case "CALL_METHOD": code[pc++] = constOf(ins.args[0] as string); code[pc++] = ins.args[1] as number; break;
        case "NEW_OBJECT": code[pc++] = classIndex.get(ins.args[0] as ClassSym)!; break;
        case "CLOSURE": {
          const caps = ins.args[1] as { kind: number; index: number }[];
          code[pc++] = idOf.get(ins.args[0] as IRFunction)!;
          code[pc++] = caps.length;
          for (const c of caps) { code[pc++] = c.kind; code[pc++] = c.index; }
          break;
        }
        default:
          for (const a of ins.args) code[pc++] = a as number;
      }
      for (let i = start; i < pc; i++) lines[i] = ins.line;
    }
    const debug: FunctionDebugInfo | undefined = opts.debugInfo === false ? undefined : {
      locals: [...starts].map(([v, start]) => ({ name: v.name, slot: v.slot, start, end: ends.get(v) ?? codeLen })),
      upvals: f.upvals,
    };
    return { name: f.name, file: fileOf(f.file), arity: f.arity, nlocals: Math.max(f.nlocals, f.arity), isAsync: f.isAsync, code, lines, debug };
  }

  const classes: BcClass[] = ir.classes.map((c) => ({
    name: c.name,
    fields: c.fields.map((f) => f.name),
    fieldTypes: fieldTypesOf(c),
    methods: new Map([...(ir.classMethods.get(c) ?? new Map()).entries()].map(([n, fn]) => [n, idOf.get(fn)!])),
    init: ir.classInits.has(c) ? idOf.get(ir.classInits.get(c)!)! : -1,
  }));

  function fieldTypesOf(c: ClassSym): Desc[] | undefined {
    const params = new Map(c.typeParams.map((p, i) => [p.id, i]));
    const out: Desc[] = [];
    for (const f of c.fields) {
      const d = describeType(f.type, { classIndex: (x) => classIndex.get(x)!, params });
      if (isDescError(d)) return undefined;
      out.push(d);
    }
    return out;
  }

  return {
    version: BYTECODE_VERSION, constants, natives, files, classes, functions,
    globals: ir.globals, entry: idOf.get(ir.entry)!,
    tests: ir.tests.map((t) => ({ name: t.name, file: fileOf(t.file), fn: idOf.get(t.fn)! })),
  };
}

function operandWords(op: Op, args: unknown[]): number {
  if (op === "CLOSURE") return 2 + 2 * (args[1] as unknown[]).length;
  const opc = OpCode[op as keyof typeof OpCode];
  return OPERAND_COUNT[opc] ?? 0;
}

// =====================================================================
// Binary format (.oumb)
//   magic "OUMB" | u8 version | sections in fixed order, all integers LEB128 varints.
// =====================================================================
class Writer {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 0xff); }
  uv(v: number) { // unsigned LEB128
    if (v < 0) throw new Error("internal: negative varint");
    do { let b = v & 0x7f; v = Math.floor(v / 128); if (v) b |= 0x80; this.bytes.push(b); } while (v);
  }
  sv(v: number) { this.uv(v < 0 ? -2 * v - 1 : 2 * v); } // zigzag
  str(s: string) { const b = new TextEncoder().encode(s); this.uv(b.length); for (const x of b) this.bytes.push(x); }
  f64(v: number) { const buf = new DataView(new ArrayBuffer(8)); buf.setFloat64(0, v, true); for (let i = 0; i < 8; i++) this.bytes.push(buf.getUint8(i)); }
}

class Reader {
  pos = 0;
  constructor(private b: Uint8Array) {}
  u8(): number { if (this.pos >= this.b.length) throw new Error("truncated bytecode"); return this.b[this.pos++]; }
  uv(): number { let r = 0, mul = 1, x; do { x = this.u8(); r += (x & 0x7f) * mul; mul *= 128; } while (x & 0x80); return r; }
  sv(): number { const u = this.uv(); return u % 2 ? -(u + 1) / 2 : u / 2; }
  str(): string { const n = this.uv(); if (this.pos + n > this.b.length) throw new Error("truncated bytecode"); const s = new TextDecoder().decode(this.b.subarray(this.pos, this.pos + n)); this.pos += n; return s; }
  f64(): number { const dv = new DataView(this.b.buffer, this.b.byteOffset + this.pos, 8); this.pos += 8; return dv.getFloat64(0, true); }
}

export function serialize(p: BcProgram): Uint8Array {
  const w = new Writer();
  for (const c of "OUMB") w.u8(c.charCodeAt(0));
  w.u8(BYTECODE_VERSION);
  w.uv(p.constants.length);
  for (const c of p.constants) {
    if (typeof c === "bigint") { w.u8(0); w.str(c.toString()); }
    else if (typeof c === "number") { w.u8(1); w.f64(c); }
    else { w.u8(2); w.str(c); }
  }
  w.uv(p.natives.length); for (const n of p.natives) w.str(n);
  w.uv(p.files.length); for (const f of p.files) w.str(f);
  w.uv(p.globals.length); for (const g of p.globals) w.str(g);
  w.uv(p.classes.length);
  for (const c of p.classes) {
    w.str(c.name);
    w.uv(c.fields.length); for (const f of c.fields) w.str(f);
    w.uv(c.methods.size); for (const [n, i] of c.methods) { w.str(n); w.uv(i); }
    w.sv(c.init);
    w.str(c.fieldTypes ? JSON.stringify(c.fieldTypes) : "");
  }
  w.uv(p.functions.length);
  for (const f of p.functions) {
    w.str(f.name); w.uv(f.file); w.uv(f.arity); w.uv(f.nlocals); w.u8(f.isAsync ? 1 : 0);
    w.uv(f.code.length);
    for (const x of f.code) w.sv(x);
    // run-length encoded line table
    let i = 0;
    const runs: [number, number][] = [];
    while (i < f.lines.length) { let j = i; while (j < f.lines.length && f.lines[j] === f.lines[i]) j++; runs.push([f.lines[i], j - i]); i = j; }
    w.uv(runs.length); for (const [line, n] of runs) { w.uv(line); w.uv(n); }
    if (f.debug) {
      w.u8(1);
      w.uv(f.debug.locals.length);
      for (const l of f.debug.locals) { w.str(l.name); w.uv(l.slot); w.uv(l.start); w.uv(l.end); }
      w.uv(f.debug.upvals.length); for (const u of f.debug.upvals) w.str(u);
    } else w.u8(0);
  }
  w.uv(p.entry);
  w.uv(p.tests.length); for (const t of p.tests) { w.str(t.name); w.uv(t.file); w.uv(t.fn); }
  return Uint8Array.from(w.bytes);
}

export function deserialize(bytes: Uint8Array): BcProgram {
  const r = new Reader(bytes);
  const magic = String.fromCharCode(r.u8(), r.u8(), r.u8(), r.u8());
  if (magic !== "OUMB") throw new Error("not an OUMUA bytecode file (bad magic)");
  const version = r.u8();
  if (!SUPPORTED_BYTECODE_VERSIONS.includes(version)) throw new Error(`unsupported bytecode version ${version} (this VM supports ${SUPPORTED_BYTECODE_VERSIONS.join(", ")}); rebuild with 'oumua build'`);
  const constants: Constant[] = [];
  for (let n = r.uv(); n > 0; n--) {
    const tag = r.u8();
    if (tag === 0) constants.push(BigInt(r.str()));
    else if (tag === 1) constants.push(r.f64());
    else if (tag === 2) constants.push(r.str());
    else throw new Error("corrupt constant pool");
  }
  const list = <T>(f: () => T): T[] => { const out: T[] = []; for (let n = r.uv(); n > 0; n--) out.push(f()); return out; };
  const natives = list(() => r.str());
  const files = list(() => r.str());
  const globals = list(() => r.str());
  const classes = list((): BcClass => {
    const name = r.str();
    const fields = list(() => r.str());
    const methods = new Map<string, number>();
    for (let n = r.uv(); n > 0; n--) { const k = r.str(); methods.set(k, r.uv()); }
    const init = r.sv();
    let fieldTypes: Desc[] | undefined;
    if (version >= 2) { const ft = r.str(); if (ft) fieldTypes = JSON.parse(ft) as Desc[]; }
    return { name, fields, methods, init, fieldTypes };
  });
  const functions = list((): BcFunction => {
    const name = r.str(), file = r.uv(), arity = r.uv(), nlocals = r.uv(), isAsync = r.u8() === 1;
    const code = new Int32Array(r.uv());
    for (let i = 0; i < code.length; i++) code[i] = r.sv();
    const lines = new Int32Array(code.length);
    let pos = 0;
    for (let n = r.uv(); n > 0; n--) { const line = r.uv(), cnt = r.uv(); lines.fill(line, pos, pos + cnt); pos += cnt; }
    let debug: FunctionDebugInfo | undefined;
    if (version >= 2 && r.u8() === 1) {
      const locals: DebugLocal[] = [];
      for (let n = r.uv(); n > 0; n--) locals.push({ name: r.str(), slot: r.uv(), start: r.uv(), end: r.uv() });
      const upvals: string[] = [];
      for (let n = r.uv(); n > 0; n--) upvals.push(r.str());
      debug = { locals, upvals };
    }
    return { name, file, arity, nlocals, isAsync, code, lines, debug };
  });
  const entry = r.uv();
  const tests = list(() => ({ name: r.str(), file: r.uv(), fn: r.uv() }));
  const prog: BcProgram = { version, constants, natives, files, classes, functions, globals, entry, tests };
  verify(prog);
  return prog;
}

/** Structural verification so that a corrupt or hostile .oumb file cannot index out of bounds in the VM. */
export function verify(p: BcProgram) {
  const fail = (m: string) => { throw new Error(`invalid bytecode: ${m}`); };
  if (p.entry >= p.functions.length) fail("entry out of range");
  for (const c of p.classes) {
    if (c.init >= p.functions.length) fail(`class ${c.name} init out of range`);
    for (const i of c.methods.values()) if (i >= p.functions.length) fail(`class ${c.name} method out of range`);
  }
  p.functions.forEach((f, fi) => {
    if (f.file >= p.files.length) fail(`function ${fi} file out of range`);
    const starts = new Set<number>();
    let pc = 0;
    while (pc < f.code.length) {
      starts.add(pc);
      const op = f.code[pc];
      if (OpCode[op] === undefined) fail(`function ${f.name}: unknown opcode ${op} at ${pc}`);
      let n = OPERAND_COUNT[op] ?? 0;
      if (op === OpCode.CLOSURE) {
        if (pc + 2 >= f.code.length) fail(`function ${f.name}: truncated instruction at ${pc}`);
        n = 2 + 2 * f.code[pc + 2];
      }
      if (pc + n >= f.code.length) fail(`function ${f.name}: truncated instruction at ${pc}`);
      const a = f.code[pc + 1];
      const within = (v: number, max: number, what: string) => { if (v < 0 || v >= max) fail(`function ${f.name}: ${what} ${v} out of range at ${pc}`); };
      switch (op) {
        case OpCode.CONST: case OpCode.CALL_METHOD: within(a, p.constants.length, "constant"); break;
        case OpCode.LOAD_LOCAL: case OpCode.STORE_LOCAL: case OpCode.BOX: case OpCode.LOAD_CELL: case OpCode.STORE_CELL: within(a, f.nlocals, "local"); break;
        case OpCode.LOAD_GLOBAL: case OpCode.STORE_GLOBAL: within(a, p.globals.length, "global"); break;
        case OpCode.CALL: within(a, p.functions.length, "function"); break;
        case OpCode.CLOSURE: within(a, p.functions.length, "function"); break;
        case OpCode.CALL_NATIVE: within(a, p.natives.length, "native"); break;
        case OpCode.NEW_OBJECT: within(a, p.classes.length, "class"); break;
      }
      pc += 1 + n;
    }
    for (const l of f.debug?.locals ?? []) if (l.slot >= f.nlocals || l.start > l.end || l.end > f.code.length) fail(`function ${f.name}: bad debug local '${l.name}'`);
    // jump targets must land on instruction boundaries
    pc = 0;
    while (pc < f.code.length) {
      const op = f.code[pc];
      let n = OPERAND_COUNT[op] ?? 0;
      if (op === OpCode.CLOSURE) n = 2 + 2 * f.code[pc + 2];
      if ((op === OpCode.JUMP || op === OpCode.JUMP_IF_FALSE || op === OpCode.JUMP_IF_TRUE) && !starts.has(f.code[pc + 1])) fail(`function ${f.name}: bad jump target at ${pc}`);
      pc += 1 + n;
    }
  });
}

export function disassemble(p: BcProgram): string {
  const out: string[] = [];
  p.functions.forEach((f, fi) => {
    out.push(`fn #${fi} ${f.name}  arity=${f.arity} locals=${f.nlocals}${f.isAsync ? " async" : ""}  [${p.files[f.file]}]`);
    let pc = 0;
    while (pc < f.code.length) {
      const op = f.code[pc];
      let n = OPERAND_COUNT[op] ?? 0;
      if (op === OpCode.CLOSURE) n = 2 + 2 * f.code[pc + 2];
      const args = Array.from(f.code.subarray(pc + 1, pc + 1 + n));
      let note = "";
      if (op === OpCode.CONST) note = `  ; ${fmtConst(p.constants[args[0]])}`;
      if (op === OpCode.CALL || op === OpCode.CLOSURE) note = `  ; ${p.functions[args[0]].name}`;
      if (op === OpCode.CALL_NATIVE) note = `  ; ${p.natives[args[0]]}`;
      if (op === OpCode.CALL_METHOD) note = `  ; .${p.constants[args[0]]}`;
      if (op === OpCode.NEW_OBJECT) note = `  ; ${p.classes[args[0]].name}`;
      out.push(`  ${String(pc).padStart(5)}  L${String(f.lines[pc]).padEnd(4)} ${OpCode[op].padEnd(14)}${args.join(" ")}${note}`);
      pc += 1 + n;
    }
    out.push("");
  });
  return out.join("\n");
}

function fmtConst(c: Constant): string {
  if (typeof c === "bigint") return `${c}i`;
  if (typeof c === "string") return JSON.stringify(c);
  return String(c);
}
