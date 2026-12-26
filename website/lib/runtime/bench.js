const MAX_NAMES = 40, EVERY_MS = 50;
export class BenchDevice {
    tell;
    start;
    every;
    inputs = new Map();
    outputs = new Map();
    inbox = new Map();
    changed = new Set();
    last = 0;
    constructor(tell = () => { }, start = {}, every = EVERY_MS) {
        this.tell = tell;
        this.start = start;
        this.every = every;
    }
    read(name) {
        let v = this.inputs.get(name);
        if (v === undefined) {
            if (this.inputs.size >= MAX_NAMES)
                return undefined;
            v = Object.hasOwn(this.start, name) ? this.start[name] : 0;
            this.inputs.set(name, v);
            this.tell({ k: "in", name, value: v });
        }
        return v;
    }
    write(name, value) {
        if (!this.outputs.has(name) && this.outputs.size >= MAX_NAMES)
            return false;
        if (Object.is(this.outputs.get(name), value))
            return true;
        this.outputs.set(name, value);
        this.changed.add(name);
        if (performance.now() - this.last >= this.every)
            this.flush();
        return true;
    }
    send(name, text) { this.tell({ k: "send", name, text: text.slice(0, 2000) }); return true; }
    receive(name) {
        if (!this.inbox.has(name)) {
            if (this.inbox.size >= MAX_NAMES)
                return undefined;
            this.inbox.set(name, []);
            this.tell({ k: "ask", name });
        }
        return this.inbox.get(name).shift() ?? null;
    }
    /** Changes an input, as if the sensor moved. */
    set(name, value) { if (this.inputs.has(name) && Number.isFinite(value))
        this.inputs.set(name, value); }
    /** Delivers text to a channel the program listens on. */
    deliver(name, text) { const q = this.inbox.get(name); if (q && q.length < 100)
        q.push(text.slice(0, 2000)); }
    /** Reports outputs that changed since the last report. Fast loops are reported 20 times a second at most. */
    flush() { this.last = performance.now(); for (const name of this.changed)
        this.tell({ k: "out", name, value: this.outputs.get(name) }); this.changed.clear(); }
}