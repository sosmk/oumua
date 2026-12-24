import { MemoryHost } from "../runtime/host.js";
/** Memory host that exposes captured output as `out` (used by self-tests). */
export class CaptureHostLite extends MemoryHost {
  get out(): string { return this.output; }
}
