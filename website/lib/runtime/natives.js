import { DecodeError, decodeValue, parseDesc, parseJsonExact } from "./typedesc.js";
import { ledgerTotals, runAi } from "../ai/runtime.js";
import { checkInt, formatFloat, INT_MAX, INT_MIN, NONE, OErr, OObject, OOk, OSome, OumuaPanic, stringify, toJson, valuesEqual } from "./values.js";
const str = (v) => v;
const int = (v) => v;
const flt = (v) => v;
const list = (v) => v;
const opt = (v) => (v === undefined ? NONE : new OSome(v));
function idx(xs, i, allowEnd = false) {
    const n = Number(i);
    if (i < 0n || n > xs.length || (!allowEnd && n === xs.length))
        throw new OumuaPanic(`list index ${i} out of bounds (length ${xs.length})`);
    return n;
}
function errMsg(e) {
    if (e instanceof Error)
        return e.message.replace(/^[A-Z]+: /, "");
    return String(e);
}
const INT_RE = /^[+-]?\d+$/;
export function buildNatives(vm) {
    const host = vm.host;
    const m = new Map();
    const def = (name, fn) => m.set(name, fn);
    const needFs = () => {
        if (!host.fs)
            throw new OumuaPanic("file system access is not permitted in this environment");
        return host.fs;
    };
    const fsResult = (f, cap = "fs.read") => {
        const denied = vm.capError(cap);
        if (denied)
            return new OErr(denied);
        try {
            return new OOk(f());
        }
        catch (e) {
            if (e instanceof OumuaPanic)
                throw e;
            return new OErr(errMsg(e));
        }
    };
    // ---------- core ----------
    def("print", ([v]) => { host.write(stringify(v) + "\n"); return null; });
    def("input", ([p]) => { const line = host.readLine(str(p)); return line === null ? NONE : new OSome(line); });
    def("panic", ([msg]) => { throw new OumuaPanic(str(msg)); });
    def("toString", ([v]) => stringify(v));
    def("range", ([a, b, inc]) => {
        const lo = int(a), hi = int(b) + (inc ? 1n : 0n);
        if (hi - lo > 50000000n)
            throw new OumuaPanic("range too large to materialise; iterate it in a for loop instead");
        const out = [];
        for (let i = lo; i < hi; i++)
            out.push(i);
        return out;
    });
    def("sleep", ([ms]) => vm.externalTask("sleep", (done) => host.setTimer(Math.max(0, Number(int(ms))), () => done(null))));
    // ---------- Integer / Float / Boolean ----------
    def("Integer.toFloat", ([v]) => Number(int(v)));
    def("Integer.toString", ([v]) => int(v).toString());
    def("Integer.pow", ([b, e]) => {
        if (int(e) < 0n)
            throw new OumuaPanic("negative exponent for Integer.pow; use Float math.pow instead");
        let r = 1n, base = int(b), ex = int(e);
        while (ex > 0n) {
            if (ex & 1n)
                r = checkInt(r * base);
            ex >>= 1n;
            if (ex)
                base = checkInt(base * base);
        }
        return r;
    });
    def("Float.toInteger", ([v]) => {
        const f = flt(v);
        if (!Number.isFinite(f))
            throw new OumuaPanic(`cannot convert ${formatFloat(f)} to Integer`);
        const r = BigInt(Math.trunc(f));
        if (r > INT_MAX || r < INT_MIN)
            throw new OumuaPanic(`${formatFloat(f)} is out of Integer range`);
        return r;
    });
    def("Float.toString", ([v]) => formatFloat(flt(v)));
    def("Float.abs", ([v]) => Math.abs(flt(v)));
    def("Float.floor", ([v]) => Math.floor(flt(v)));
    def("Float.ceil", ([v]) => Math.ceil(flt(v)));
    def("Float.round", ([v]) => Math.round(flt(v)));
    def("Float.sqrt", ([v]) => Math.sqrt(flt(v)));
    def("Float.isNaN", ([v]) => Number.isNaN(flt(v)));
    def("Boolean.toString", ([v]) => (v ? "true" : "false"));
    // ---------- String ----------
    const chars = (s) => Array.from(s);
    def("String.length", ([s]) => BigInt(chars(str(s)).length));
    def("String.upper", ([s]) => str(s).toUpperCase());
    def("String.lower", ([s]) => str(s).toLowerCase());
    def("String.trim", ([s]) => str(s).trim());
    def("String.contains", ([s, p]) => str(s).includes(str(p)));
    def("String.startsWith", ([s, p]) => str(s).startsWith(str(p)));
    def("String.endsWith", ([s, p]) => str(s).endsWith(str(p)));
    def("String.split", ([s, sep]) => (str(sep) === "" ? chars(str(s)) : str(s).split(str(sep))));
    def("String.replace", ([s, a, b]) => (str(a) === "" ? str(s) : str(s).split(str(a)).join(str(b))));
    def("String.indexOf", ([s, p]) => {
        const i = str(s).indexOf(str(p));
        return i < 0 ? NONE : new OSome(BigInt(chars(str(s).slice(0, i)).length));
    });
    def("String.substring", ([s, a, b]) => {
        const cs = chars(str(s));
        const lo = Number(int(a)), hi = Number(int(b));
        if (lo < 0 || hi > cs.length || lo > hi)
            throw new OumuaPanic(`substring(${a}, ${b}) out of bounds for length ${cs.length}`);
        return cs.slice(lo, hi).join("");
    });
    def("String.chars", ([s]) => chars(str(s)));
    def("String.repeat", ([s, n]) => {
        if (int(n) < 0n)
            throw new OumuaPanic("repeat count must not be negative");
        if (int(n) * BigInt(str(s).length) > 100000000n)
            throw new OumuaPanic("repeat result too large");
        return str(s).repeat(Number(int(n)));
    });
    def("String.parseInteger", ([s]) => {
        const t = str(s).trim();
        if (!INT_RE.test(t))
            return NONE;
        const v = BigInt(t);
        return v > INT_MAX || v < INT_MIN ? NONE : new OSome(v);
    });
    def("String.parseFloat", ([s]) => {
        const t = str(s).trim();
        if (!/^[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?|Infinity|NaN)$/.test(t))
            return NONE;
        return new OSome(Number(t));
    });
    def("String.toString", ([s]) => s);
    // Counts characters the way length() does, so an emoji is one character wide.
    const padding = (s, w, f, name) => {
        if (!f)
            throw new OumuaPanic(`${name} fill must not be empty`);
        const n = Number(w) - [...s].length, fill = [...f];
        if (n > 1 << 24)
            throw new OumuaPanic(`${name} result too large`);
        return n <= 0 ? "" : fill.length === 1 ? f.repeat(n) : Array.from({ length: n }, (_, i) => fill[i % fill.length]).join("");
    };
    def("String.padStart", ([s, w, f]) => padding(str(s), int(w), str(f), "padStart") + str(s));
    def("String.padEnd", ([s, w, f]) => str(s) + padding(str(s), int(w), str(f), "padEnd"));
    def("String.trimStart", ([s]) => str(s).trimStart());
    def("String.trimEnd", ([s]) => str(s).trimEnd());
    def("String.count", ([s, p]) => (str(p) === "" ? 0n : BigInt(str(s).split(str(p)).length - 1)));
    // ---------- List ----------
    def("List.length", ([xs]) => BigInt(list(xs).length));
    def("List.push", ([xs, v]) => { list(xs).push(v); return null; });
    def("List.pop", ([xs]) => opt(list(xs).length ? list(xs).pop() : undefined));
    def("List.get", ([xs, i]) => { const n = Number(int(i)); return int(i) < 0n || n >= list(xs).length ? NONE : new OSome(list(xs)[n]); });
    def("List.set", ([xs, i, v]) => { list(xs)[idx(list(xs), int(i))] = v; return null; });
    def("List.insert", ([xs, i, v]) => { list(xs).splice(idx(list(xs), int(i), true), 0, v); return null; });
    def("List.removeAt", ([xs, i]) => list(xs).splice(idx(list(xs), int(i)), 1)[0]);
    def("List.contains", ([xs, v]) => list(xs).some((x) => valuesEqual(x, v)));
    def("List.indexOf", ([xs, v]) => { const i = list(xs).findIndex((x) => valuesEqual(x, v)); return i < 0 ? NONE : new OSome(BigInt(i)); });
    def("List.slice", ([xs, a, b]) => {
        const l = list(xs), lo = Number(int(a)), hi = Number(int(b));
        if (int(a) < 0n || hi > l.length || lo > hi)
            throw new OumuaPanic(`slice(${a}, ${b}) out of bounds for length ${l.length}`);
        return l.slice(lo, hi);
    });
    def("List.reverse", ([xs]) => [...list(xs)].reverse());
    def("List.concat", ([xs, ys]) => [...list(xs), ...list(ys)]);
    def("List.join", ([xs, sep]) => list(xs).map((x) => stringify(x)).join(str(sep)));
    def("List.clear", ([xs]) => { list(xs).length = 0; return null; });
    def("List.distinct", ([xs]) => {
        const out = [];
        for (const x of list(xs))
            if (!out.some((y) => valuesEqual(x, y)))
                out.push(x);
        return out;
    });
    // ---------- Map ----------
    const map = (v) => v;
    def("Map.length", ([mp]) => BigInt(map(mp).size));
    def("Map.get", ([mp, k]) => (map(mp).has(k) ? new OSome(map(mp).get(k)) : NONE));
    def("Map.set", ([mp, k, v]) => { map(mp).set(k, v); return null; });
    def("Map.has", ([mp, k]) => map(mp).has(k));
    def("Map.remove", ([mp, k]) => map(mp).delete(k));
    def("Map.keys", ([mp]) => [...map(mp).keys()]);
    def("Map.values", ([mp]) => [...map(mp).values()]);
    def("Map.clear", ([mp]) => { map(mp).clear(); return null; });
    // ---------- Set ----------
    const set = (v) => v;
    def("Set.length", ([s]) => BigInt(set(s).size));
    def("Set.add", ([s, v]) => { set(s).add(v); return null; });
    def("Set.has", ([s, v]) => set(s).has(v));
    def("Set.remove", ([s, v]) => set(s).delete(v));
    def("Set.toList", ([s]) => [...set(s)]);
    // ---------- math ----------
    def("math.sqrt", ([x]) => Math.sqrt(flt(x)));
    def("math.sin", ([x]) => Math.sin(flt(x)));
    def("math.cos", ([x]) => Math.cos(flt(x)));
    def("math.tan", ([x]) => Math.tan(flt(x)));
    def("math.atan2", ([y, x]) => Math.atan2(flt(y), flt(x)));
    def("math.log", ([x]) => Math.log(flt(x)));
    def("math.exp", ([x]) => Math.exp(flt(x)));
    def("math.pow", ([b, e]) => Math.pow(flt(b), flt(e)));
    def("math.random", () => host.random());
    def("math.randomInt", ([lo, hi]) => {
        if (int(hi) < int(lo))
            throw new OumuaPanic("randomInt: high must be >= low");
        const span = int(hi) - int(lo) + 1n;
        return int(lo) + BigInt(Math.floor(host.random() * Number(span)));
    });
    // ---------- fs ----------
    def("fs.readFile", ([p]) => fsResult(() => needFs().readFile(str(p))));
    def("fs.writeFile", ([p, c]) => fsResult(() => { needFs().writeFile(str(p), str(c)); return null; }, "fs.write"));
    def("fs.appendFile", ([p, c]) => fsResult(() => { needFs().appendFile(str(p), str(c)); return null; }, "fs.write"));
    def("fs.exists", ([p]) => { vm.requireCap("fs.read"); return needFs().exists(str(p)); });
    def("fs.listDir", ([p]) => fsResult(() => needFs().listDir(str(p))));
    def("fs.remove", ([p]) => fsResult(() => { needFs().remove(str(p)); return null; }, "fs.write"));
    def("fs.mkdir", ([p]) => fsResult(() => { needFs().mkdir(str(p)); return null; }, "fs.write"));
    // ---------- time / env / json ----------
    def("time.now", () => BigInt(Math.floor(host.now())));
    def("time.monotonic", () => host.monotonic());
    def("env.args", () => [...host.args]);
    const noPort = (kind, name) => { throw new OumuaPanic(`this device has no ${kind} called '${name}'`); };
    def("device.read", ([n]) => { const v = host.device?.read?.(str(n)); return v === undefined ? noPort("input", str(n)) : Number(v); });
    def("device.write", ([n, v]) => { if (!host.device?.write?.(str(n), flt(v)))
        noPort("output", str(n)); return null; });
    def("device.send", ([n, t]) => { if (!host.device?.send?.(str(n), str(t)))
        noPort("channel", str(n)); return null; });
    def("device.receive", ([n]) => { const v = host.device?.receive?.(str(n)); return v === undefined ? noPort("channel", str(n)) : opt(v ?? undefined); });
    def("env.get", ([n]) => { vm.requireCap("env"); return opt(host.env(str(n))); });
    def("json.stringify", ([v]) => JSON.stringify(toJson(v)));
    def("json.stringifyPretty", ([v]) => JSON.stringify(toJson(v), null, 2));
    def("json.decode", ([desc, text]) => {
        let parsed;
        try {
            parsed = parseJsonExact(str(text));
        }
        catch (e) {
            return new OErr(`invalid JSON: ${errMsg(e)}`);
        }
        try {
            return new OOk(decodeValue(parsed, parseDesc(str(desc)), vm.program.classes));
        }
        catch (e) {
            if (e instanceof DecodeError)
                return new OErr(e.message);
            throw e;
        }
    });
    def("json.isValid", ([text]) => { try {
        JSON.parse(str(text));
        return true;
    }
    catch {
        return false;
    } });
    def("time.parseIso", ([t]) => {
        const s = str(t).trim();
        if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s))
            return NONE;
        if (Number(s.slice(8, 10)) > new Date(Date.UTC(2000 + (Number(s.slice(0, 4)) % 400), Number(s.slice(5, 7)), 0)).getUTCDate())
            return NONE; // e.g. 30 February
        const ms = Date.parse(s.length === 10 ? s + "T00:00:00Z" : s);
        return Number.isNaN(ms) ? NONE : new OSome(BigInt(ms));
    });
    // ---------- log ----------
    const LEVELS = ["debug", "info", "warn", "error"];
    const threshold = Math.max(0, LEVELS.indexOf((host.env("OUMUA_LOG") ?? "info").toLowerCase()));
    for (const [i, level] of LEVELS.entries()) {
        def(`log.${level}`, ([msg]) => {
            if (i < threshold)
                return null;
            const line = `${new Date(host.now()).toISOString()} ${level.toUpperCase().padEnd(5)} ${str(msg)}\n`;
            (host.writeErr ?? host.write).call(host, line);
            return null;
        });
    }
    // ---------- crypto / encoding ----------
    const needCrypto = () => { if (!host.crypto)
        throw new OumuaPanic("cryptography is not available in this environment"); return host.crypto; };
    const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    def("crypto.sha256", ([t]) => needCrypto().sha256(str(t)));
    def("crypto.hmacSha256", ([k, t]) => needCrypto().hmacSha256(str(k), str(t)));
    def("crypto.randomHex", ([n]) => {
        if (int(n) < 0n || int(n) > 65536n)
            throw new OumuaPanic("randomHex: byteCount must be between 0 and 65536");
        return hex(needCrypto().randomBytes(Number(int(n))));
    });
    def("crypto.uuid", () => {
        const b = needCrypto().randomBytes(16);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        const h = hex(b);
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    });
    def("crypto.constantTimeEquals", ([a, b]) => {
        const x = new TextEncoder().encode(str(a)), y = new TextEncoder().encode(str(b));
        let diff = x.length ^ y.length;
        for (let i = 0; i < Math.max(x.length, y.length); i++)
            diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
        return diff === 0;
    });
    const utf8 = new TextEncoder(), fromUtf8 = new TextDecoder("utf-8", { fatal: true });
    def("encoding.base64Encode", ([t]) => { let bin = ""; for (const b of utf8.encode(str(t)))
        bin += String.fromCharCode(b); return btoa(bin); });
    def("encoding.base64Decode", ([t]) => {
        try {
            return new OOk(fromUtf8.decode(Uint8Array.from(atob(str(t).trim()), (c) => c.charCodeAt(0))));
        }
        catch {
            return new OErr("invalid base64 or not UTF-8 text");
        }
    });
    def("encoding.hexEncode", ([t]) => hex(utf8.encode(str(t))));
    def("encoding.urlEncode", ([t]) => encodeURIComponent(str(t)));
    def("encoding.urlDecode", ([t]) => { try {
        return new OOk(decodeURIComponent(str(t)));
    }
    catch {
        return new OErr("invalid percent-encoding");
    } });
    // ---------- process ----------
    const stdClass = (name) => {
        const c = vm.program.classes.find((x) => x.name === name);
        if (!c)
            throw new Error(`internal: std class ${name} missing`);
        return c;
    };
    def("process.run", ([prog, args, timeout]) => {
        const denied = vm.capError("process");
        return vm.externalTask("process", (done) => {
            if (denied) {
                done(new OErr(denied));
                return;
            }
            if (!host.runProcess) {
                done(new OErr("process execution is not permitted (grant it with --allow-process or [permissions] process = true)"));
                return;
            }
            const t = Number(int(timeout));
            host.runProcess(str(prog), list(args).map(str), t > 0 ? t : 30_000).then((r) => done(new OOk(new OObject(stdClass("ProcessResult"), [BigInt(r.code), r.stdout, r.stderr]))), (e) => done(new OErr(errMsg(e))));
        });
    });
    def("process.cwd", () => { vm.requireCap("fs.read"); needFs(); if (!host.cwd)
        throw new OumuaPanic("cwd is not available in this environment"); return host.cwd(); });
    // ---------- ai ----------
    const specCache = new Map();
    def("ai.invoke", ([specText, instructions, args]) => {
        let spec = specCache.get(str(specText));
        if (!spec) {
            spec = JSON.parse(str(specText));
            specCache.set(str(specText), spec);
        }
        const sp = spec;
        return vm.externalTask(`ai ${sp.name}`, (done) => {
            runAi(vm, sp, str(instructions), list(args)).then(done, (e) => vm.failExternal(e));
        });
    });
    def("ai.usage", () => {
        const t = ledgerTotals(vm.aiLedger);
        return new OObject(stdClass("AiUsage"), [BigInt(t.calls), BigInt(t.inputTokens), BigInt(t.outputTokens), t.costUsd === null ? NONE : new OSome(t.costUsd), t.durationMs]);
    });
    // ---------- http ----------
    const http = (method, url, body) => {
        const denied = vm.capError("net");
        return vm.externalTask(`http ${method}`, (done) => {
            if (denied) {
                done(new OErr(denied));
                return;
            }
            if (!host.httpRequest) {
                done(new OErr("network access is not permitted in this environment"));
                return;
            }
            host.httpRequest(method, url, body).then((text) => done(new OOk(text)), (e) => done(new OErr(errMsg(e))));
        });
    };
    def("http.get", ([u]) => http("GET", str(u)));
    def("http.post", ([u, b]) => http("POST", str(u), str(b)));
    // Persistent key-value storage for OUMUA Cloud apps (host.store). Elsewhere every call returns Err.
    const store = (label, run) => vm.externalTask(label, (done) => {
        if (!host.store) {
            done(new OErr("app storage is only available to apps running on OUMUA Cloud"));
            return;
        }
        run(host.store).then((v) => done(new OOk(v)), (e) => done(new OErr(errMsg(e))));
    });
    def("store.get", ([k]) => store("store get", async (s) => { const v = await s.get(str(k)); return v === null ? NONE : new OSome(v); }));
    def("store.set", ([k, v]) => store("store set", async (s) => { await s.set(str(k), str(v)); return null; }));
    def("store.delete", ([k]) => store("store delete", async (s) => { await s.delete(str(k)); return null; }));
    def("store.keys", ([p]) => store("store keys", async (s) => (await s.keys(str(p)))));
    return m;
}