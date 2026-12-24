// The OUMUA virtual machine: a stack-based bytecode interpreter with cooperative fibers.
import { OpCode } from "../bytecode.js";
import { buildNatives } from "./natives.js";
import { Cell, checkInt, NONE, OClosure, OErr, OObject, OOk, OSome, OTask, OumuaPanic, stringify, UNINIT, valuesEqual, } from "./values.js";
export class Fiber {
    task;
    stack = [];
    frames = [];
    /** Capability scope. null = whatever the host permits; a Set restricts further (AI tool execution). */
    caps = null;
    constructor(task) {
        this.task = task;
    }
}
const MAX_FRAMES_DEFAULT = 20_000;
export class VM {
    program;
    host;
    globals;
    natives;
    runQueue = [];
    pending = 0;
    wake = null;
    budget;
    maxFrames;
    instrument = null;
    pausedFiber = null;
    /** The fiber currently executing (natives use it for capability checks). */
    currentFiber = null;
    /** AI usage for this run. */
    aiLedger = [];
    externalError = null;
    /** Abort the run from host code (an unexpected failure inside an external task). */
    failExternal(e) {
        this.externalError ??= e;
        this.wake?.();
    }
    constructor(program, host, opts = {}) {
        this.program = program;
        this.host = host;
        this.globals = new Array(program.globals.length).fill(UNINIT);
        const table = buildNatives(this);
        this.natives = program.natives.map((name) => {
            const fn = table.get(name);
            if (!fn)
                throw new Error(`bytecode requires native '${name}', which this runtime does not provide`);
            return fn;
        });
        this.budget = opts.instructionBudget ?? 0;
        this.maxFrames = opts.maxFrames ?? MAX_FRAMES_DEFAULT;
    }
    // ---------- public entry points ----------
    /** Run the program entry (all module initialisers). Rejects with OumuaPanic on panic. */
    async run() {
        await this.runToCompletion(this.spawn(this.program.entry, [], null).task);
    }
    /** Run one function (e.g. a test) to completion in a fresh scheduler state. */
    async runFunction(fnIndex) {
        this.runQueue = [];
        const fiber = this.spawn(fnIndex, [], null);
        await this.runToCompletion(fiber.task);
        return fiber.task.value;
    }
    /** Call a function from the host after the program has finished initialising (e.g. a Cloud request
     *  handler): drives the scheduler until that call completes. Callers must not overlap invocations. */
    async invoke(fnIndex, args) {
        const fiber = this.spawn(fnIndex, args, null);
        await this.runToCompletion(fiber.task);
        return fiber.task.value;
    }
    /** Call an OUMUA function from the host (e.g. an AI tool) in a new fiber with an optional capability scope. */
    callFunction(fnIndex, args, caps = null) {
        const fiber = this.spawn(fnIndex, args, null);
        fiber.caps = caps;
        return this.awaitTask(fiber.task);
    }
    awaitTask(task) {
        if (task.done)
            return Promise.resolve(task.value);
        return new Promise((resolve) => task.listeners.push(resolve));
    }
    /** Throws unless the current fiber's capability scope includes `cap`. */
    requireCap(cap) {
        const caps = this.currentFiber?.caps;
        if (caps && !caps.has(cap))
            throw new OumuaPanic(`permission denied: '${cap}' was not granted to this AI agent's tools (add it to the agent's 'allow' list)`);
    }
    /** Like requireCap but returns an error message instead of throwing. */
    capError(cap) {
        const caps = this.currentFiber?.caps;
        return caps && !caps.has(cap) ? `permission denied: '${cap}' was not granted to this AI agent's tools` : null;
    }
    // ---------- scheduling ----------
    spawn(fnIndex, args, cells) {
        const fn = this.program.functions[fnIndex];
        const fiber = new Fiber(new OTask(fn.name));
        for (const a of args)
            fiber.stack.push(a);
        for (let i = args.length; i < fn.nlocals; i++)
            fiber.stack.push(null);
        fiber.frames.push({ fnIndex, fn, ip: 0, base: 0, cells, lastLine: -1 });
        this.instrument?.onCall?.(fnIndex);
        this.runQueue.push(fiber);
        this.wake?.();
        return fiber;
    }
    async runToCompletion(main) {
        for (;;) {
            while (this.runQueue.length) {
                this.runFiber(this.runQueue.shift());
                if (this.pausedFiber) {
                    const f = this.pausedFiber;
                    this.pausedFiber = null;
                    await this.instrument.paused(f);
                }
            }
            if (this.externalError) {
                const e = this.externalError;
                this.externalError = null;
                throw e;
            }
            if (this.pending > 0) {
                await new Promise((resolve) => { this.wake = resolve; });
                this.wake = null;
                if (this.externalError) {
                    const e = this.externalError;
                    this.externalError = null;
                    throw e;
                }
                continue;
            }
            if (!main.done)
                throw new OumuaPanic("deadlock: the main task is waiting on a task that can never complete");
            return;
        }
    }
    /** Create a task completed later by host I/O. */
    externalTask(name, start) {
        const task = new OTask(name);
        this.pending++;
        let finished = false;
        start((v) => {
            if (finished)
                return;
            finished = true;
            this.pending--;
            this.completeTask(task, v);
            this.wake?.();
        });
        return task;
    }
    completeTask(task, v) {
        task.done = true;
        task.value = v;
        for (const w of task.waiters) {
            w.stack.push(v);
            this.runQueue.push(w);
        }
        task.waiters = [];
        for (const l of task.listeners.splice(0))
            l(v);
    }
    // ---------- interpreter ----------
    runFiber(fiber) {
        const P = this.program;
        const consts = P.constants;
        const functions = P.functions;
        const globals = this.globals;
        const stack = fiber.stack;
        let frame = fiber.frames[fiber.frames.length - 1];
        let code = frame.fn.code;
        let ip = frame.ip;
        let base = frame.base;
        const inst = this.instrument;
        this.currentFiber = fiber;
        const pushFrame = (fnIndex, argc, cells) => {
            const fn = functions[fnIndex];
            if (fn.isAsync) {
                const args = stack.splice(stack.length - argc, argc);
                const child = this.spawn(fnIndex, args, cells);
                child.caps = fiber.caps; // async work started by a tool stays inside the tool's scope
                stack.push(child.task);
                return;
            }
            if (fiber.frames.length >= this.maxFrames)
                throw new OumuaPanic("stack overflow (recursion too deep)");
            frame.ip = ip;
            const newBase = stack.length - argc;
            for (let i = argc; i < fn.nlocals; i++)
                stack.push(null);
            frame = { fnIndex, fn, ip: 0, base: newBase, cells, lastLine: -1 };
            fiber.frames.push(frame);
            if (inst?.onCall)
                inst.onCall(fnIndex);
            code = fn.code;
            ip = 0;
            base = newBase;
        };
        try {
            for (;;) {
                if (inst !== null) {
                    const line = frame.fn.lines[ip];
                    if (inst.onInstr)
                        inst.onInstr(frame.fnIndex, line);
                    if (line !== frame.lastLine && inst.onLine) {
                        const afterReturn = frame.lastLine === -2;
                        frame.lastLine = line;
                        if (inst.onLine(fiber, frame, line, afterReturn)) {
                            frame.ip = ip;
                            this.pausedFiber = fiber;
                            this.runQueue.unshift(fiber);
                            return;
                        }
                    }
                }
                const op = code[ip++];
                switch (op) {
                    case OpCode.CONST:
                        stack.push(consts[code[ip++]]);
                        break;
                    case OpCode.NIL:
                        stack.push(null);
                        break;
                    case OpCode.TRUE:
                        stack.push(true);
                        break;
                    case OpCode.FALSE:
                        stack.push(false);
                        break;
                    case OpCode.POP:
                        stack.pop();
                        break;
                    case OpCode.DUP:
                        stack.push(stack[stack.length - 1]);
                        break;
                    case OpCode.DUP2: {
                        const n = stack.length;
                        stack.push(stack[n - 2], stack[n - 1]);
                        break;
                    }
                    case OpCode.LOAD_LOCAL:
                        stack.push(stack[base + code[ip++]]);
                        break;
                    case OpCode.STORE_LOCAL:
                        stack[base + code[ip++]] = stack.pop();
                        break;
                    case OpCode.LOAD_GLOBAL: {
                        const g = code[ip++];
                        const v = globals[g];
                        if (v === UNINIT)
                            throw new OumuaPanic(`global '${P.globals[g]}' was used before it was initialised`);
                        stack.push(v);
                        break;
                    }
                    case OpCode.STORE_GLOBAL:
                        globals[code[ip++]] = stack.pop();
                        break;
                    case OpCode.BOX: {
                        const s = base + code[ip++];
                        stack[s] = new Cell(stack[s]);
                        break;
                    }
                    case OpCode.LOAD_CELL:
                        stack.push(stack[base + code[ip++]].v);
                        break;
                    case OpCode.STORE_CELL:
                        stack[base + code[ip++]].v = stack.pop();
                        break;
                    case OpCode.LOAD_UPVAL:
                        stack.push(frame.cells[code[ip++]].v);
                        break;
                    case OpCode.STORE_UPVAL:
                        frame.cells[code[ip++]].v = stack.pop();
                        break;
                    case OpCode.ADD_I: {
                        const b = stack.pop();
                        stack.push(checkInt(stack.pop() + b));
                        break;
                    }
                    case OpCode.SUB_I: {
                        const b = stack.pop();
                        stack.push(checkInt(stack.pop() - b));
                        break;
                    }
                    case OpCode.MUL_I: {
                        const b = stack.pop();
                        stack.push(checkInt(stack.pop() * b));
                        break;
                    }
                    case OpCode.DIV_I: {
                        const b = stack.pop();
                        if (b === 0n)
                            throw new OumuaPanic("integer division by zero");
                        stack.push(checkInt(stack.pop() / b));
                        break;
                    }
                    case OpCode.MOD_I: {
                        const b = stack.pop();
                        if (b === 0n)
                            throw new OumuaPanic("integer modulo by zero");
                        stack.push(stack.pop() % b);
                        break;
                    }
                    case OpCode.NEG_I:
                        stack.push(checkInt(-stack.pop()));
                        break;
                    case OpCode.ADD_F: {
                        const b = stack.pop();
                        stack.push(stack.pop() + b);
                        break;
                    }
                    case OpCode.SUB_F: {
                        const b = stack.pop();
                        stack.push(stack.pop() - b);
                        break;
                    }
                    case OpCode.MUL_F: {
                        const b = stack.pop();
                        stack.push(stack.pop() * b);
                        break;
                    }
                    case OpCode.DIV_F: {
                        const b = stack.pop();
                        stack.push(stack.pop() / b);
                        break;
                    }
                    case OpCode.MOD_F: {
                        const b = stack.pop();
                        stack.push(stack.pop() % b);
                        break;
                    }
                    case OpCode.NEG_F:
                        stack.push(-stack.pop());
                        break;
                    case OpCode.CONCAT: {
                        const b = stack.pop();
                        stack.push(stack.pop() + b);
                        break;
                    }
                    case OpCode.EQ: {
                        const b = stack.pop();
                        stack.push(valuesEqual(stack.pop(), b));
                        break;
                    }
                    case OpCode.NE: {
                        const b = stack.pop();
                        stack.push(!valuesEqual(stack.pop(), b));
                        break;
                    }
                    case OpCode.LT: {
                        const b = stack.pop();
                        stack.push(stack.pop() < b);
                        break;
                    }
                    case OpCode.LE: {
                        const b = stack.pop();
                        stack.push(stack.pop() <= b);
                        break;
                    }
                    case OpCode.GT: {
                        const b = stack.pop();
                        stack.push(stack.pop() > b);
                        break;
                    }
                    case OpCode.GE: {
                        const b = stack.pop();
                        stack.push(stack.pop() >= b);
                        break;
                    }
                    case OpCode.NOT:
                        stack.push(!stack.pop());
                        break;
                    case OpCode.JUMP: {
                        const t = code[ip];
                        if (t < ip) {
                            if (this.budget && --this.budget === 0)
                                throw new OumuaPanic("instruction budget exhausted");
                            if (inst !== null)
                                frame.lastLine = -1; // each loop iteration is a new line event
                        }
                        ip = t;
                        break;
                    }
                    case OpCode.JUMP_IF_FALSE: {
                        const t = code[ip++];
                        if (!stack.pop())
                            ip = t;
                        break;
                    }
                    case OpCode.JUMP_IF_TRUE: {
                        const t = code[ip++];
                        if (stack.pop())
                            ip = t;
                        break;
                    }
                    case OpCode.CALL: {
                        const fi = code[ip++], argc = code[ip++];
                        if (this.budget && --this.budget === 0)
                            throw new OumuaPanic("instruction budget exhausted");
                        pushFrame(fi, argc, null);
                        break;
                    }
                    case OpCode.CALL_NATIVE: {
                        const ni = code[ip++], argc = code[ip++];
                        const args = argc ? stack.splice(stack.length - argc, argc) : [];
                        frame.ip = ip;
                        stack.push(this.natives[ni](args));
                        break;
                    }
                    case OpCode.CALL_CLOSURE: {
                        const argc = code[ip++];
                        const pos = stack.length - argc - 1;
                        const clo = stack[pos];
                        stack.splice(pos, 1);
                        if (this.budget && --this.budget === 0)
                            throw new OumuaPanic("instruction budget exhausted");
                        pushFrame(clo.fn, argc, clo.cells);
                        break;
                    }
                    case OpCode.CALL_METHOD: {
                        const name = consts[code[ip++]], argc = code[ip++];
                        const recv = stack[stack.length - argc - 1];
                        const fi = recv.cls.methods.get(name);
                        if (fi === undefined)
                            throw new OumuaPanic(`object of class ${recv.cls.name} has no method '${name}'`);
                        pushFrame(fi, argc + 1, null);
                        break;
                    }
                    case OpCode.RETURN: {
                        const v = stack.pop();
                        if (inst?.onReturn)
                            inst.onReturn(frame.fnIndex);
                        fiber.frames.pop();
                        stack.length = base;
                        if (fiber.frames.length === 0) {
                            this.completeTask(fiber.task, v);
                            return;
                        }
                        frame = fiber.frames[fiber.frames.length - 1];
                        code = frame.fn.code;
                        ip = frame.ip;
                        base = frame.base;
                        if (inst !== null)
                            frame.lastLine = -2; // returning into a line is a (marked) line event
                        stack.push(v);
                        break;
                    }
                    case OpCode.CLOSURE: {
                        const fi = code[ip++], n = code[ip++];
                        const cells = new Array(n);
                        for (let i = 0; i < n; i++) {
                            const kind = code[ip++], idx = code[ip++];
                            cells[i] = kind === 0 ? stack[base + idx] : frame.cells[idx];
                        }
                        stack.push(new OClosure(fi, cells, functions[fi].name));
                        break;
                    }
                    case OpCode.NEW_LIST: {
                        const n = code[ip++];
                        stack.push(n ? stack.splice(stack.length - n, n) : []);
                        break;
                    }
                    case OpCode.NEW_SET: {
                        const n = code[ip++];
                        stack.push(new Set(n ? stack.splice(stack.length - n, n) : []));
                        break;
                    }
                    case OpCode.NEW_MAP: {
                        const n = code[ip++];
                        const items = n ? stack.splice(stack.length - 2 * n, 2 * n) : [];
                        const m = new Map();
                        for (let i = 0; i < items.length; i += 2)
                            m.set(items[i], items[i + 1]);
                        stack.push(m);
                        break;
                    }
                    case OpCode.INDEX_GET: {
                        const idx = stack.pop(), obj = stack.pop();
                        stack.push(indexGet(obj, idx));
                        break;
                    }
                    case OpCode.INDEX_SET: {
                        const v = stack.pop(), idx = stack.pop(), obj = stack.pop();
                        if (Array.isArray(obj))
                            obj[listIndex(obj, idx)] = v;
                        else
                            obj.set(idx, v);
                        break;
                    }
                    case OpCode.NEW_OBJECT: {
                        const cls = P.classes[code[ip++]];
                        stack.push(new OObject(cls, new Array(cls.fields.length).fill(UNINIT)));
                        break;
                    }
                    case OpCode.GET_FIELD: {
                        const i = code[ip++];
                        const o = stack.pop();
                        const v = o.fields[i];
                        if (v === UNINIT)
                            throw new OumuaPanic(`field '${o.cls.fields[i]}' of ${o.cls.name} was read before it was initialised`);
                        stack.push(v);
                        break;
                    }
                    case OpCode.SET_FIELD: {
                        const i = code[ip++];
                        const v = stack.pop();
                        stack.pop().fields[i] = v;
                        break;
                    }
                    case OpCode.SOME:
                        stack.push(new OSome(stack.pop()));
                        break;
                    case OpCode.NONE:
                        stack.push(NONE);
                        break;
                    case OpCode.OK:
                        stack.push(new OOk(stack.pop()));
                        break;
                    case OpCode.ERR:
                        stack.push(new OErr(stack.pop()));
                        break;
                    case OpCode.IS_SOME:
                        stack.push(stack.pop() instanceof OSome);
                        break;
                    case OpCode.IS_OK:
                        stack.push(stack.pop() instanceof OOk);
                        break;
                    case OpCode.UNWRAP:
                        stack.push(stack.pop().value);
                        break;
                    case OpCode.STRINGIFY:
                        stack.push(stringify(stack.pop()));
                        break;
                    case OpCode.ITER_ARRAY: {
                        const v = stack.pop();
                        if (Array.isArray(v))
                            stack.push(v);
                        else if (v instanceof Set)
                            stack.push([...v]);
                        else if (v instanceof Map)
                            stack.push([...v.keys()]);
                        else
                            stack.push(Array.from(v));
                        break;
                    }
                    case OpCode.LEN:
                        stack.push(stack.pop().length);
                        break;
                    case OpCode.ARRAY_GET: {
                        const i = stack.pop();
                        stack.push(stack.pop()[i]);
                        break;
                    }
                    case OpCode.AWAIT: {
                        const t = stack.pop();
                        if (t.done) {
                            stack.push(t.value);
                            break;
                        }
                        t.waiters.push(fiber);
                        frame.ip = ip;
                        return; // suspended; resumed by completeTask
                    }
                    default:
                        throw new Error(`invalid opcode ${op} at ${frame.fn.name}:${ip - 1}`);
                }
            }
        }
        catch (e) {
            frame.ip = ip;
            if (e instanceof OumuaPanic) {
                if (!e.trace.length) {
                    e.trace = this.traceOf(fiber);
                    this.instrument?.onPanic?.(fiber, e);
                }
                throw e;
            }
            if (e instanceof RangeError && /Invalid array length|Maximum/.test(e.message)) {
                const p = new OumuaPanic("out of memory");
                p.trace = this.traceOf(fiber);
                throw p;
            }
            throw e;
        }
    }
    traceOf(fiber) {
        const out = [];
        for (let i = fiber.frames.length - 1; i >= 0; i--) {
            const f = fiber.frames[i];
            const pc = Math.max(0, f.ip - 1);
            const line = f.fn.lines[Math.min(pc, f.fn.lines.length - 1)] ?? 0;
            out.push(`at ${f.fn.name} (${this.program.files[f.fn.file]}:${line})`);
        }
        return out;
    }
}
function listIndex(list, idx) {
    const i = Number(idx);
    if (idx < 0n || i >= list.length)
        throw new OumuaPanic(`list index ${idx} out of bounds (length ${list.length})`);
    return i;
}
function indexGet(obj, idx) {
    if (Array.isArray(obj))
        return obj[listIndex(obj, idx)];
    if (obj instanceof Map) {
        if (!obj.has(idx))
            throw new OumuaPanic(`key ${stringify(idx, true)} not found in map`);
        return obj.get(idx);
    }
    const chars = Array.from(obj);
    const i = Number(idx);
    if (idx < 0n || i >= chars.length)
        throw new OumuaPanic(`string index ${idx} out of bounds (length ${chars.length})`);
    return chars[i];
}