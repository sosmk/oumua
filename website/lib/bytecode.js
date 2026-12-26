// OUMUA bytecode: opcode table, assembler (IR -> bytecode), and the binary .oumb format.
import { AiSpec } from "./ir.js";
import { describeType, isDescError } from "./describe.js";
/** Current format version written by `serialize`. */
export const BYTECODE_VERSION = 2;
/** Versions this VM can load. v1 = Phase 1 (no field types, no debug info). */
export const SUPPORTED_BYTECODE_VERSIONS = [1, 2];
export var OpCode;
(function (OpCode) {
    OpCode[OpCode["NOP"] = 0] = "NOP";
    OpCode[OpCode["CONST"] = 1] = "CONST";
    OpCode[OpCode["NIL"] = 2] = "NIL";
    OpCode[OpCode["TRUE"] = 3] = "TRUE";
    OpCode[OpCode["FALSE"] = 4] = "FALSE";
    OpCode[OpCode["POP"] = 5] = "POP";
    OpCode[OpCode["DUP"] = 6] = "DUP";
    OpCode[OpCode["DUP2"] = 7] = "DUP2";
    OpCode[OpCode["LOAD_LOCAL"] = 10] = "LOAD_LOCAL";
    OpCode[OpCode["STORE_LOCAL"] = 11] = "STORE_LOCAL";
    OpCode[OpCode["LOAD_GLOBAL"] = 12] = "LOAD_GLOBAL";
    OpCode[OpCode["STORE_GLOBAL"] = 13] = "STORE_GLOBAL";
    OpCode[OpCode["BOX"] = 14] = "BOX";
    OpCode[OpCode["LOAD_CELL"] = 15] = "LOAD_CELL";
    OpCode[OpCode["STORE_CELL"] = 16] = "STORE_CELL";
    OpCode[OpCode["LOAD_UPVAL"] = 17] = "LOAD_UPVAL";
    OpCode[OpCode["STORE_UPVAL"] = 18] = "STORE_UPVAL";
    OpCode[OpCode["ADD_I"] = 20] = "ADD_I";
    OpCode[OpCode["SUB_I"] = 21] = "SUB_I";
    OpCode[OpCode["MUL_I"] = 22] = "MUL_I";
    OpCode[OpCode["DIV_I"] = 23] = "DIV_I";
    OpCode[OpCode["MOD_I"] = 24] = "MOD_I";
    OpCode[OpCode["NEG_I"] = 25] = "NEG_I";
    OpCode[OpCode["ADD_F"] = 26] = "ADD_F";
    OpCode[OpCode["SUB_F"] = 27] = "SUB_F";
    OpCode[OpCode["MUL_F"] = 28] = "MUL_F";
    OpCode[OpCode["DIV_F"] = 29] = "DIV_F";
    OpCode[OpCode["MOD_F"] = 30] = "MOD_F";
    OpCode[OpCode["NEG_F"] = 31] = "NEG_F";
    OpCode[OpCode["CONCAT"] = 35] = "CONCAT";
    OpCode[OpCode["EQ"] = 36] = "EQ";
    OpCode[OpCode["NE"] = 37] = "NE";
    OpCode[OpCode["LT"] = 38] = "LT";
    OpCode[OpCode["LE"] = 39] = "LE";
    OpCode[OpCode["GT"] = 40] = "GT";
    OpCode[OpCode["GE"] = 41] = "GE";
    OpCode[OpCode["NOT"] = 42] = "NOT";
    OpCode[OpCode["JUMP"] = 45] = "JUMP";
    OpCode[OpCode["JUMP_IF_FALSE"] = 46] = "JUMP_IF_FALSE";
    OpCode[OpCode["JUMP_IF_TRUE"] = 47] = "JUMP_IF_TRUE";
    OpCode[OpCode["CALL"] = 50] = "CALL";
    OpCode[OpCode["CALL_NATIVE"] = 51] = "CALL_NATIVE";
    OpCode[OpCode["CALL_CLOSURE"] = 52] = "CALL_CLOSURE";
    OpCode[OpCode["CALL_METHOD"] = 53] = "CALL_METHOD";
    OpCode[OpCode["RETURN"] = 54] = "RETURN";
    OpCode[OpCode["CLOSURE"] = 55] = "CLOSURE";
    OpCode[OpCode["NEW_LIST"] = 60] = "NEW_LIST";
    OpCode[OpCode["NEW_MAP"] = 61] = "NEW_MAP";
    OpCode[OpCode["NEW_SET"] = 62] = "NEW_SET";
    OpCode[OpCode["INDEX_GET"] = 63] = "INDEX_GET";
    OpCode[OpCode["INDEX_SET"] = 64] = "INDEX_SET";
    OpCode[OpCode["NEW_OBJECT"] = 65] = "NEW_OBJECT";
    OpCode[OpCode["GET_FIELD"] = 66] = "GET_FIELD";
    OpCode[OpCode["SET_FIELD"] = 67] = "SET_FIELD";
    OpCode[OpCode["SOME"] = 70] = "SOME";
    OpCode[OpCode["NONE"] = 71] = "NONE";
    OpCode[OpCode["OK"] = 72] = "OK";
    OpCode[OpCode["ERR"] = 73] = "ERR";
    OpCode[OpCode["IS_SOME"] = 74] = "IS_SOME";
    OpCode[OpCode["IS_OK"] = 75] = "IS_OK";
    OpCode[OpCode["UNWRAP"] = 76] = "UNWRAP";
    OpCode[OpCode["STRINGIFY"] = 80] = "STRINGIFY";
    OpCode[OpCode["ITER_ARRAY"] = 81] = "ITER_ARRAY";
    OpCode[OpCode["LEN"] = 82] = "LEN";
    OpCode[OpCode["ARRAY_GET"] = 83] = "ARRAY_GET";
    OpCode[OpCode["AWAIT"] = 84] = "AWAIT";
})(OpCode || (OpCode = {}));
/** Number of fixed operands per opcode. CLOSURE additionally has 2*n trailing operands. */
export const OPERAND_COUNT = {
    [OpCode.CONST]: 1, [OpCode.LOAD_LOCAL]: 1, [OpCode.STORE_LOCAL]: 1, [OpCode.LOAD_GLOBAL]: 1, [OpCode.STORE_GLOBAL]: 1,
    [OpCode.BOX]: 1, [OpCode.LOAD_CELL]: 1, [OpCode.STORE_CELL]: 1, [OpCode.LOAD_UPVAL]: 1, [OpCode.STORE_UPVAL]: 1,
    [OpCode.JUMP]: 1, [OpCode.JUMP_IF_FALSE]: 1, [OpCode.JUMP_IF_TRUE]: 1,
    [OpCode.CALL]: 2, [OpCode.CALL_NATIVE]: 2, [OpCode.CALL_CLOSURE]: 1, [OpCode.CALL_METHOD]: 2, [OpCode.CLOSURE]: 2,
    [OpCode.NEW_LIST]: 1, [OpCode.NEW_MAP]: 1, [OpCode.NEW_SET]: 1, [OpCode.NEW_OBJECT]: 1, [OpCode.GET_FIELD]: 1, [OpCode.SET_FIELD]: 1,
};
export function assemble(ir, opts = {}) {
    const constants = [];
    const constIndex = new Map();
    const natives = [];
    const nativeIndex = new Map();
    const files = [];
    const fileIndex = new Map();
    const classIndex = new Map(ir.classes.map((c, i) => [c, i]));
    const constOf = (v) => {
        const key = `${typeof v}:${typeof v === "number" && Object.is(v, -0) ? "-0" : String(v)}`;
        let i = constIndex.get(key);
        if (i === undefined) {
            i = constants.length;
            constants.push(v);
            constIndex.set(key, i);
        }
        return i;
    };
    const nativeOf = (name) => {
        let i = nativeIndex.get(name);
        if (i === undefined) {
            i = natives.length;
            natives.push(name);
            nativeIndex.set(name, i);
        }
        return i;
    };
    const fileOf = (name) => {
        let i = fileIndex.get(name);
        if (i === undefined) {
            i = files.length;
            files.push(name);
            fileIndex.set(name, i);
        }
        return i;
    };
    // Leave out standard-library functions the program never uses, so small programs stay small.
    const used = new Set(), todo = [ir.entry, ...ir.functions.filter((f) => f.file !== "<std>"), ...ir.classInits.values(), ...[...ir.classMethods.values()].flatMap((m) => [...m.values()])];
    for (let f = todo.pop(); f; f = todo.pop()) {
        if (used.has(f))
            continue;
        used.add(f);
        for (const { op, args: [a] } of f.code)
            if (op === "CALL" || op === "CLOSURE")
                todo.push(a);
            else if (a instanceof AiSpec)
                todo.push(...a.spec.tools.map((t) => t.fn));
    }
    const kept = ir.functions.filter((f) => used.has(f));
    const idOf = new Map(kept.map((f, i) => [f, i]));
    const functions = kept.map((f) => assembleFunction(f));
    function assembleFunction(f) {
        // Pass 1: label offsets.
        const offsets = new Map();
        let pc = 0;
        const starts = new Map(), ends = new Map();
        for (const ins of f.code) {
            if (ins.op === "LABEL") {
                offsets.set(ins.args[0], pc);
                continue;
            }
            if (ins.op === "DBG_START") {
                const v = ins.args[0];
                if (!starts.has(v))
                    starts.set(v, pc);
                continue;
            }
            if (ins.op === "DBG_END") {
                const v = ins.args[0];
                ends.set(v, Math.max(ends.get(v) ?? 0, pc));
                continue;
            }
            pc += 1 + operandWords(ins.op, ins.args);
        }
        const codeLen = pc;
        const code = new Int32Array(pc);
        const lines = new Int32Array(pc);
        pc = 0;
        for (const ins of f.code) {
            if (ins.op === "LABEL" || ins.op === "DBG_START" || ins.op === "DBG_END")
                continue;
            const start = pc;
            const opc = OpCode[ins.op];
            if (opc === undefined)
                throw new Error(`internal: unknown op ${ins.op}`);
            code[pc++] = opc;
            switch (ins.op) {
                case "CONST": {
                    const c = ins.args[0];
                    code[pc++] = constOf(c instanceof AiSpec ? c.json((fn) => idOf.get(fn)) : c);
                    break;
                }
                case "JUMP":
                case "JUMP_IF_FALSE":
                case "JUMP_IF_TRUE":
                    code[pc++] = offsets.get(ins.args[0]);
                    break;
                case "CALL":
                    code[pc++] = idOf.get(ins.args[0]);
                    code[pc++] = ins.args[1];
                    break;
                case "CALL_NATIVE":
                    code[pc++] = nativeOf(ins.args[0]);
                    code[pc++] = ins.args[1];
                    break;
                case "CALL_METHOD":
                    code[pc++] = constOf(ins.args[0]);
                    code[pc++] = ins.args[1];
                    break;
                case "NEW_OBJECT":
                    code[pc++] = classIndex.get(ins.args[0]);
                    break;
                case "CLOSURE": {
                    const caps = ins.args[1];
                    code[pc++] = idOf.get(ins.args[0]);
                    code[pc++] = caps.length;
                    for (const c of caps) {
                        code[pc++] = c.kind;
                        code[pc++] = c.index;
                    }
                    break;
                }
                default:
                    for (const a of ins.args)
                        code[pc++] = a;
            }
            for (let i = start; i < pc; i++)
                lines[i] = ins.line;
        }
        const debug = opts.debugInfo === false ? undefined : {
            locals: [...starts].map(([v, start]) => ({ name: v.name, slot: v.slot, start, end: ends.get(v) ?? codeLen })),
            upvals: f.upvals,
        };
        return { name: f.name, file: fileOf(f.file), arity: f.arity, nlocals: Math.max(f.nlocals, f.arity), isAsync: f.isAsync, code, lines, debug };
    }
    const classes = ir.classes.map((c) => ({
        name: c.name,
        fields: c.fields.map((f) => f.name),
        fieldTypes: fieldTypesOf(c),
        methods: new Map([...(ir.classMethods.get(c) ?? new Map()).entries()].map(([n, fn]) => [n, idOf.get(fn)])),
        init: ir.classInits.has(c) ? idOf.get(ir.classInits.get(c)) : -1,
    }));
    function fieldTypesOf(c) {
        const params = new Map(c.typeParams.map((p, i) => [p.id, i]));
        const out = [];
        for (const f of c.fields) {
            const d = describeType(f.type, { classIndex: (x) => classIndex.get(x), params });
            if (isDescError(d))
                return undefined;
            out.push(d);
        }
        return out;
    }
    return {
        version: BYTECODE_VERSION, constants, natives, files, classes, functions,
        globals: ir.globals, entry: idOf.get(ir.entry),
        tests: ir.tests.map((t) => ({ name: t.name, file: fileOf(t.file), fn: idOf.get(t.fn) })),
    };
}
function operandWords(op, args) {
    if (op === "CLOSURE")
        return 2 + 2 * args[1].length;
    const opc = OpCode[op];
    return OPERAND_COUNT[opc] ?? 0;
}
// =====================================================================
// Binary format (.oumb)
//   magic "OUMB" | u8 version | sections in fixed order, all integers LEB128 varints.
// =====================================================================
class Writer {
    bytes = [];
    u8(v) { this.bytes.push(v & 0xff); }
    uv(v) {
        if (v < 0)
            throw new Error("internal: negative varint");
        do {
            let b = v & 0x7f;
            v = Math.floor(v / 128);
            if (v)
                b |= 0x80;
            this.bytes.push(b);
        } while (v);
    }
    sv(v) { this.uv(v < 0 ? -2 * v - 1 : 2 * v); } // zigzag
    str(s) { const b = new TextEncoder().encode(s); this.uv(b.length); for (const x of b)
        this.bytes.push(x); }
    f64(v) { const buf = new DataView(new ArrayBuffer(8)); buf.setFloat64(0, v, true); for (let i = 0; i < 8; i++)
        this.bytes.push(buf.getUint8(i)); }
}
class Reader {
    b;
    pos = 0;
    constructor(b) {
        this.b = b;
    }
    u8() { if (this.pos >= this.b.length)
        throw new Error("truncated bytecode"); return this.b[this.pos++]; }
    uv() { let r = 0, mul = 1, x; do {
        x = this.u8();
        r += (x & 0x7f) * mul;
        mul *= 128;
    } while (x & 0x80); return r; }
    sv() { const u = this.uv(); return u % 2 ? -(u + 1) / 2 : u / 2; }
    str() { const n = this.uv(); if (this.pos + n > this.b.length)
        throw new Error("truncated bytecode"); const s = new TextDecoder().decode(this.b.subarray(this.pos, this.pos + n)); this.pos += n; return s; }
    f64() { const dv = new DataView(this.b.buffer, this.b.byteOffset + this.pos, 8); this.pos += 8; return dv.getFloat64(0, true); }
}
export function serialize(p) {
    const w = new Writer();
    for (const c of "OUMB")
        w.u8(c.charCodeAt(0));
    w.u8(BYTECODE_VERSION);
    w.uv(p.constants.length);
    for (const c of p.constants) {
        if (typeof c === "bigint") {
            w.u8(0);
            w.str(c.toString());
        }
        else if (typeof c === "number") {
            w.u8(1);
            w.f64(c);
        }
        else {
            w.u8(2);
            w.str(c);
        }
    }
    w.uv(p.natives.length);
    for (const n of p.natives)
        w.str(n);
    w.uv(p.files.length);
    for (const f of p.files)
        w.str(f);
    w.uv(p.globals.length);
    for (const g of p.globals)
        w.str(g);
    w.uv(p.classes.length);
    for (const c of p.classes) {
        w.str(c.name);
        w.uv(c.fields.length);
        for (const f of c.fields)
            w.str(f);
        w.uv(c.methods.size);
        for (const [n, i] of c.methods) {
            w.str(n);
            w.uv(i);
        }
        w.sv(c.init);
        w.str(c.fieldTypes ? JSON.stringify(c.fieldTypes) : "");
    }
    w.uv(p.functions.length);
    for (const f of p.functions) {
        w.str(f.name);
        w.uv(f.file);
        w.uv(f.arity);
        w.uv(f.nlocals);
        w.u8(f.isAsync ? 1 : 0);
        w.uv(f.code.length);
        for (const x of f.code)
            w.sv(x);
        // run-length encoded line table
        let i = 0;
        const runs = [];
        while (i < f.lines.length) {
            let j = i;
            while (j < f.lines.length && f.lines[j] === f.lines[i])
                j++;
            runs.push([f.lines[i], j - i]);
            i = j;
        }
        w.uv(runs.length);
        for (const [line, n] of runs) {
            w.uv(line);
            w.uv(n);
        }
        if (f.debug) {
            w.u8(1);
            w.uv(f.debug.locals.length);
            for (const l of f.debug.locals) {
                w.str(l.name);
                w.uv(l.slot);
                w.uv(l.start);
                w.uv(l.end);
            }
            w.uv(f.debug.upvals.length);
            for (const u of f.debug.upvals)
                w.str(u);
        }
        else
            w.u8(0);
    }
    w.uv(p.entry);
    w.uv(p.tests.length);
    for (const t of p.tests) {
        w.str(t.name);
        w.uv(t.file);
        w.uv(t.fn);
    }
    return Uint8Array.from(w.bytes);
}
export function deserialize(bytes) {
    const r = new Reader(bytes);
    const magic = String.fromCharCode(r.u8(), r.u8(), r.u8(), r.u8());
    if (magic !== "OUMB")
        throw new Error("not an OUMUA bytecode file (bad magic)");
    const version = r.u8();
    if (!SUPPORTED_BYTECODE_VERSIONS.includes(version))
        throw new Error(`unsupported bytecode version ${version} (this VM supports ${SUPPORTED_BYTECODE_VERSIONS.join(", ")}); rebuild with 'oumua build'`);
    const constants = [];
    for (let n = r.uv(); n > 0; n--) {
        const tag = r.u8();
        if (tag === 0)
            constants.push(BigInt(r.str()));
        else if (tag === 1)
            constants.push(r.f64());
        else if (tag === 2)
            constants.push(r.str());
        else
            throw new Error("corrupt constant pool");
    }
    const list = (f) => { const out = []; for (let n = r.uv(); n > 0; n--)
        out.push(f()); return out; };
    const natives = list(() => r.str());
    const files = list(() => r.str());
    const globals = list(() => r.str());
    const classes = list(() => {
        const name = r.str();
        const fields = list(() => r.str());
        const methods = new Map();
        for (let n = r.uv(); n > 0; n--) {
            const k = r.str();
            methods.set(k, r.uv());
        }
        const init = r.sv();
        let fieldTypes;
        if (version >= 2) {
            const ft = r.str();
            if (ft)
                fieldTypes = JSON.parse(ft);
        }
        return { name, fields, methods, init, fieldTypes };
    });
    const functions = list(() => {
        const name = r.str(), file = r.uv(), arity = r.uv(), nlocals = r.uv(), isAsync = r.u8() === 1;
        const code = new Int32Array(r.uv());
        for (let i = 0; i < code.length; i++)
            code[i] = r.sv();
        const lines = new Int32Array(code.length);
        let pos = 0;
        for (let n = r.uv(); n > 0; n--) {
            const line = r.uv(), cnt = r.uv();
            lines.fill(line, pos, pos + cnt);
            pos += cnt;
        }
        let debug;
        if (version >= 2 && r.u8() === 1) {
            const locals = [];
            for (let n = r.uv(); n > 0; n--)
                locals.push({ name: r.str(), slot: r.uv(), start: r.uv(), end: r.uv() });
            const upvals = [];
            for (let n = r.uv(); n > 0; n--)
                upvals.push(r.str());
            debug = { locals, upvals };
        }
        return { name, file, arity, nlocals, isAsync, code, lines, debug };
    });
    const entry = r.uv();
    const tests = list(() => ({ name: r.str(), file: r.uv(), fn: r.uv() }));
    const prog = { version, constants, natives, files, classes, functions, globals, entry, tests };
    verify(prog);
    return prog;
}
/** Structural verification so that a corrupt or hostile .oumb file cannot index out of bounds in the VM. */
export function verify(p) {
    const fail = (m) => { throw new Error(`invalid bytecode: ${m}`); };
    if (p.entry >= p.functions.length)
        fail("entry out of range");
    for (const c of p.classes) {
        if (c.init >= p.functions.length)
            fail(`class ${c.name} init out of range`);
        for (const i of c.methods.values())
            if (i >= p.functions.length)
                fail(`class ${c.name} method out of range`);
    }
    p.functions.forEach((f, fi) => {
        if (f.file >= p.files.length)
            fail(`function ${fi} file out of range`);
        const starts = new Set();
        let pc = 0;
        while (pc < f.code.length) {
            starts.add(pc);
            const op = f.code[pc];
            if (OpCode[op] === undefined)
                fail(`function ${f.name}: unknown opcode ${op} at ${pc}`);
            let n = OPERAND_COUNT[op] ?? 0;
            if (op === OpCode.CLOSURE) {
                if (pc + 2 >= f.code.length)
                    fail(`function ${f.name}: truncated instruction at ${pc}`);
                n = 2 + 2 * f.code[pc + 2];
            }
            if (pc + n >= f.code.length)
                fail(`function ${f.name}: truncated instruction at ${pc}`);
            const a = f.code[pc + 1];
            const within = (v, max, what) => { if (v < 0 || v >= max)
                fail(`function ${f.name}: ${what} ${v} out of range at ${pc}`); };
            switch (op) {
                case OpCode.CONST:
                case OpCode.CALL_METHOD:
                    within(a, p.constants.length, "constant");
                    break;
                case OpCode.LOAD_LOCAL:
                case OpCode.STORE_LOCAL:
                case OpCode.BOX:
                case OpCode.LOAD_CELL:
                case OpCode.STORE_CELL:
                    within(a, f.nlocals, "local");
                    break;
                case OpCode.LOAD_GLOBAL:
                case OpCode.STORE_GLOBAL:
                    within(a, p.globals.length, "global");
                    break;
                case OpCode.CALL:
                    within(a, p.functions.length, "function");
                    break;
                case OpCode.CLOSURE:
                    within(a, p.functions.length, "function");
                    break;
                case OpCode.CALL_NATIVE:
                    within(a, p.natives.length, "native");
                    break;
                case OpCode.NEW_OBJECT:
                    within(a, p.classes.length, "class");
                    break;
            }
            pc += 1 + n;
        }
        for (const l of f.debug?.locals ?? [])
            if (l.slot >= f.nlocals || l.start > l.end || l.end > f.code.length)
                fail(`function ${f.name}: bad debug local '${l.name}'`);
        // jump targets must land on instruction boundaries
        pc = 0;
        while (pc < f.code.length) {
            const op = f.code[pc];
            let n = OPERAND_COUNT[op] ?? 0;
            if (op === OpCode.CLOSURE)
                n = 2 + 2 * f.code[pc + 2];
            if ((op === OpCode.JUMP || op === OpCode.JUMP_IF_FALSE || op === OpCode.JUMP_IF_TRUE) && !starts.has(f.code[pc + 1]))
                fail(`function ${f.name}: bad jump target at ${pc}`);
            pc += 1 + n;
        }
    });
}
export function disassemble(p) {
    const out = [];
    p.functions.forEach((f, fi) => {
        out.push(`fn #${fi} ${f.name}  arity=${f.arity} locals=${f.nlocals}${f.isAsync ? " async" : ""}  [${p.files[f.file]}]`);
        let pc = 0;
        while (pc < f.code.length) {
            const op = f.code[pc];
            let n = OPERAND_COUNT[op] ?? 0;
            if (op === OpCode.CLOSURE)
                n = 2 + 2 * f.code[pc + 2];
            const args = Array.from(f.code.subarray(pc + 1, pc + 1 + n));
            let note = "";
            if (op === OpCode.CONST)
                note = `  ; ${fmtConst(p.constants[args[0]])}`;
            if (op === OpCode.CALL || op === OpCode.CLOSURE)
                note = `  ; ${p.functions[args[0]].name}`;
            if (op === OpCode.CALL_NATIVE)
                note = `  ; ${p.natives[args[0]]}`;
            if (op === OpCode.CALL_METHOD)
                note = `  ; .${p.constants[args[0]]}`;
            if (op === OpCode.NEW_OBJECT)
                note = `  ; ${p.classes[args[0]].name}`;
            out.push(`  ${String(pc).padStart(5)}  L${String(f.lines[pc]).padEnd(4)} ${OpCode[op].padEnd(14)}${args.join(" ")}${note}`);
            pc += 1 + n;
        }
        out.push("");
    });
    return out.join("\n");
}
function fmtConst(c) {
    if (typeof c === "bigint")
        return `${c}i`;
    if (typeof c === "string")
        return JSON.stringify(c);
    return String(c);
}