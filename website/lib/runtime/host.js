/** In-memory host used by tests and sandboxed environments: no fs, no network, captured output. */
export class MemoryHost {
    output = "";
    errOutput = "";
    inputLines = [];
    args = [];
    vars = new Map();
    files;
    fs;
    httpRequest;
    ai;
    store;
    device;
    seed = 42;
    constructor(opts = {}) {
        if (opts.files) {
            const files = new Map();
            this.files = files;
            this.fs = {
                readFile: (p) => { const c = files.get(p); if (c === undefined)
                    throw new Error(`no such file: ${p}`); return c; },
                writeFile: (p, c) => { files.set(p, c); },
                appendFile: (p, c) => { files.set(p, (files.get(p) ?? "") + c); },
                exists: (p) => files.has(p),
                listDir: (p) => [...files.keys()].filter((k) => k.startsWith(p.endsWith("/") ? p : p + "/")).map((k) => k.slice(p.length + (p.endsWith("/") ? 0 : 1))),
                remove: (p) => { if (!files.delete(p))
                    throw new Error(`no such file: ${p}`); },
                mkdir: () => { },
            };
        }
    }
    write(text) { this.output += text; }
    writeErr(text) { this.errOutput += text; }
    readLine(prompt) { this.output += prompt; return this.inputLines.length ? this.inputLines.shift() : null; }
    env(name) { return this.vars.get(name); }
    now() { return 1_700_000_000_000; }
    monotonic() { return performance.now(); }
    random() { this.seed = (this.seed * 1103515245 + 12345) % 2147483648; return this.seed / 2147483648; }
    setTimer(ms, cb) { setTimeout(cb, ms); }
}