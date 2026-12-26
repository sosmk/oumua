// Oumua Core in a web page (or Node).
//   const core = await loadCore(wasmBytes);
//   const vm = core.open(program, { write: (text) => ..., device: { read: (name) => ..., write: (name, value) => ... } });
//   vm.step(1000)  ->  "more" | "waiting" | "done" | "failed"
const STATES = ["more", "waiting", "done", "failed"];
class Stop extends Error {}
/** Compiles the engine once. Every program you open then gets its own copy, so programs can't touch each other. */
export async function loadCore(bytes) {
  const module = await WebAssembly.compile(bytes);
  return { open: (program, host = {}, memory = 64 * 1024) => new Core(module, program, host, memory) };
}
class Core {
  constructor(module, program, host, memory) {
    const dec = new TextDecoder(), enc = new TextEncoder();
    const u8 = () => new Uint8Array(this.x.memory.buffer), text = (p, n) => dec.decode(u8().subarray(p, p + n));
    const name = (p) => { const m = u8(); let e = p; while (m[e]) e++; return dec.decode(m.subarray(p, e)); };
    const put = (p, bytes) => { u8().set(bytes, p); return bytes.length; };
    this.name = name;
    const t0 = performance.now(), d = host.device ?? {};
    this.x = new WebAssembly.Instance(module, { env: {
      sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2, log: Math.log, exp: Math.exp, pow: Math.pow, fmod: (a, b) => a % b,
      core_throw: () => { throw new Stop(); },
      core_parse: (p, n) => Number(text(p, n)),
      core_exponential: (p, digits, v) => put(p, enc.encode(v.toExponential(digits))),
      core_write: (_, p, n) => host.write?.(text(p, n)),
      core_millis: () => (host.millis ? host.millis() : performance.now() - t0), core_unix: () => Date.now(), core_random: () => (host.random ?? Math.random)(),
      core_read: (_, n, at) => { const v = d.read?.(name(n)); if (v === undefined) return 0; new DataView(this.x.memory.buffer).setFloat64(at, v, true); return 1; },
      core_set: (_, n, v) => (d.write?.(name(n), v) ? 1 : 0),
      core_send: (_, n, p, k) => (d.send?.(name(n), text(p, k)) ? 1 : 0),
      core_receive: (_, n, p, size) => { const v = d.receive?.(name(n)); if (v === undefined) return -2; if (v === null) return -1; const b = enc.encode(v); return put(p, b.length > size ? enc.encode([...v].reduce((s, c) => (enc.encode(s + c).length <= size ? s + c : s), "")) : b); },
    } }).exports;
    const at = this.x.web_open(program.length, memory);
    if (!at) throw new Error("not enough memory");
    u8().set(program, at);
    this.state = this.run(() => this.x.web_load(program.length));
  }
  run(f) {
    const sp = this.x.__stack_pointer.value;
    try { return STATES[f()]; } catch (e) { if (!(e instanceof Stop)) throw e; this.x.__stack_pointer.value = sp; return STATES[this.x.web_failed()]; }
  }
  /** Runs for about `max` loop turns and calls. */
  step(max = 1000) { return (this.state = this.run(() => this.x.web_step(max))); }
  /** After "waiting": milliseconds until the program wants to go on. */
  get wait() { return this.x.web_wait(); }
  /** After "failed": what went wrong and where. */
  get error() { return this.name(this.x.web_error()); }
  /** The most memory the program has needed, in bytes. */
  get peak() { return this.x.web_memory(1); }
}
