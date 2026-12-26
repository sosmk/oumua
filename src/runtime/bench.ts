// A pretend device for trying programs without any hardware: inputs start at 0 and can be changed while the program
// runs, and outputs are remembered. Whoever creates it is told about each new name and value, and can show them.
import type { HostDevice } from "./host.js";

export type BenchEvent =
  | { k: "in"; name: string; value: number } // the program reads this input
  | { k: "out"; name: string; value: number } // the program changed this output
  | { k: "send"; name: string; text: string } // the program sent this
  | { k: "ask"; name: string }; // the program is listening here

const MAX_NAMES = 40, EVERY_MS = 50;

export class BenchDevice implements HostDevice {
  readonly inputs = new Map<string, number>();
  readonly outputs = new Map<string, number>();
  private inbox = new Map<string, string[]>();
  private changed = new Set<string>();
  private last = 0;
  constructor(private tell: (e: BenchEvent) => void = () => {}, private start: Record<string, number> = {}, private every = EVERY_MS) {}

  read(name: string): number | undefined {
    let v = this.inputs.get(name);
    if (v === undefined) {
      if (this.inputs.size >= MAX_NAMES) return undefined;
      v = Object.hasOwn(this.start, name) ? this.start[name] : 0;
      this.inputs.set(name, v); this.tell({ k: "in", name, value: v });
    }
    return v;
  }
  write(name: string, value: number): boolean {
    if (!this.outputs.has(name) && this.outputs.size >= MAX_NAMES) return false;
    if (Object.is(this.outputs.get(name), value)) return true;
    this.outputs.set(name, value); this.changed.add(name);
    if (performance.now() - this.last >= this.every) this.flush();
    return true;
  }
  send(name: string, text: string): boolean { this.tell({ k: "send", name, text: text.slice(0, 2000) }); return true; }
  receive(name: string): string | null | undefined {
    if (!this.inbox.has(name)) { if (this.inbox.size >= MAX_NAMES) return undefined; this.inbox.set(name, []); this.tell({ k: "ask", name }); }
    return this.inbox.get(name)!.shift() ?? null;
  }
  /** Changes an input, as if the sensor moved. */
  set(name: string, value: number) { if (this.inputs.has(name) && Number.isFinite(value)) this.inputs.set(name, value); }
  /** Delivers text to a channel the program listens on. */
  deliver(name: string, text: string) { const q = this.inbox.get(name); if (q && q.length < 100) q.push(text.slice(0, 2000)); }
  /** Reports outputs that changed since the last report. Fast loops are reported 20 times a second at most. */
  flush() { this.last = performance.now(); for (const name of this.changed) this.tell({ k: "out", name, value: this.outputs.get(name)! }); this.changed.clear(); }
}
