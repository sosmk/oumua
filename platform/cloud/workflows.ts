// Workflow engine for OUMUA Cloud. A workflow is a JSON definition whose steps call actions of a
// deployed app (entry-module functions declared `function name(input: String) -> String`), with
// typed inputs, templated step inputs, conditions, retries with backoff, error policies, schedules,
// run history, per-step logs and failure notifications.
export interface WorkflowDef {
  inputSchema?: { type: "object"; properties: Record<string, { type: "string" | "number" | "integer" | "boolean" | "object" | "array" }>; required?: string[] };
  steps: { id: string; action: string; input?: unknown; if?: string; retries?: number; backoffMs?: number; onError?: "fail" | "continue" }[];
  output?: unknown;
}

export class WorkflowError extends Error {}

const ID = /^[a-z][a-z0-9_]{0,39}$/i;

export function validateDefinition(d: unknown): WorkflowDef {
  if (!d || typeof d !== "object") throw new WorkflowError("definition must be an object");
  const def = d as WorkflowDef;
  if (!Array.isArray(def.steps) || !def.steps.length || def.steps.length > 50) throw new WorkflowError("steps must be a list of 1–50 steps");
  const seen = new Set<string>();
  for (const s of def.steps) {
    if (!s || typeof s !== "object" || typeof s.id !== "string" || !ID.test(s.id)) throw new WorkflowError("every step needs an id (letters, digits, '_')");
    if (seen.has(s.id)) throw new WorkflowError(`duplicate step id '${s.id}'`);
    seen.add(s.id);
    if (typeof s.action !== "string" || !ID.test(s.action)) throw new WorkflowError(`step '${s.id}' needs an action (the name of an app function)`);
    if (s.retries !== undefined && (!Number.isInteger(s.retries) || s.retries < 0 || s.retries > 5)) throw new WorkflowError(`step '${s.id}': retries must be 0–5`);
    if (s.backoffMs !== undefined && (!Number.isInteger(s.backoffMs) || s.backoffMs < 0 || s.backoffMs > 60_000)) throw new WorkflowError(`step '${s.id}': backoffMs must be 0–60000`);
    if (s.onError !== undefined && s.onError !== "fail" && s.onError !== "continue") throw new WorkflowError(`step '${s.id}': onError must be "fail" or "continue"`);
    if (s.if !== undefined) parseCondition(s.if);
  }
  if (def.inputSchema) {
    if (def.inputSchema.type !== "object" || typeof def.inputSchema.properties !== "object") throw new WorkflowError("inputSchema must be {type: \"object\", properties: {...}}");
    for (const [k, v] of Object.entries(def.inputSchema.properties)) if (!["string", "number", "integer", "boolean", "object", "array"].includes(v?.type)) throw new WorkflowError(`inputSchema.${k} has an unsupported type`);
  }
  return def;
}

export function validateInput(def: WorkflowDef, input: unknown): void {
  const s = def.inputSchema;
  if (!s) return;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new WorkflowError("input must be a JSON object");
  const o = input as Record<string, unknown>;
  for (const r of s.required ?? []) if (!(r in o)) throw new WorkflowError(`input is missing required field '${r}'`);
  for (const [k, v] of Object.entries(o)) {
    const t = s.properties[k]?.type;
    if (!t) throw new WorkflowError(`input has unknown field '${k}'`);
    const ok = t === "integer" ? Number.isInteger(v) : t === "array" ? Array.isArray(v) : t === "object" ? !!v && typeof v === "object" && !Array.isArray(v) : typeof v === t;
    if (!ok) throw new WorkflowError(`input field '${k}' must be ${t}`);
  }
}

const get = (ctx: Record<string, unknown>, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), ctx);

/** Replaces {{path}} placeholders; a string that is exactly one placeholder keeps the value's type. */
export function render(tpl: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof tpl === "string") {
    const whole = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(tpl);
    if (whole) return get(ctx, whole[1]);
    return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => { const v = get(ctx, p); return v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v); });
  }
  if (Array.isArray(tpl)) return tpl.map((x) => render(x, ctx));
  if (tpl && typeof tpl === "object") return Object.fromEntries(Object.entries(tpl).map(([k, v]) => [k, render(v, ctx)]));
  return tpl;
}

/** Conditions: `path exists`, `path == literal`, `!=`, `>`, `<`, `>=`, `<=` (literal is JSON). */
export function parseCondition(s: string): { path: string; op: string; value?: unknown } {
  const m = /^\s*([\w.]+)\s*(==|!=|>=|<=|>|<|exists|missing)\s*(.*?)\s*$/.exec(s);
  if (!m) throw new WorkflowError(`invalid condition '${s}' (use e.g. steps.check.output.ok == true)`);
  if (m[2] === "exists" || m[2] === "missing") { if (m[3]) throw new WorkflowError(`invalid condition '${s}'`); return { path: m[1], op: m[2] }; }
  let value: unknown;
  try { value = JSON.parse(m[3]); } catch { throw new WorkflowError(`invalid literal in condition '${s}' (strings need double quotes)`); }
  return { path: m[1], op: m[2], value };
}
export function evalCondition(s: string, ctx: Record<string, unknown>): boolean {
  const c = parseCondition(s);
  const v = get(ctx, c.path);
  switch (c.op) {
    case "exists": return v !== undefined && v !== null;
    case "missing": return v === undefined || v === null;
    case "==": return JSON.stringify(v) === JSON.stringify(c.value);
    case "!=": return JSON.stringify(v) !== JSON.stringify(c.value);
    case ">": return typeof v === "number" && typeof c.value === "number" && v > c.value;
    case "<": return typeof v === "number" && typeof c.value === "number" && v < c.value;
    case ">=": return typeof v === "number" && typeof c.value === "number" && v >= c.value;
    case "<=": return typeof v === "number" && typeof c.value === "number" && v <= c.value;
  }
  return false;
}

export interface StepRecord { id: string; action: string; status: "succeeded" | "failed" | "skipped"; attempts: number; input?: string; output?: string; error?: string; ms: number }

export async function runWorkflow(def: WorkflowDef, input: unknown, call: (action: string, input: string) => Promise<{ output?: string; error?: string }>, opts: { sleep?: (ms: number) => Promise<void> } = {}): Promise<{ ok: boolean; output?: unknown; steps: StepRecord[]; error?: string }> {
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const steps: Record<string, { output: unknown; error?: string; status: string }> = {};
  const records: StepRecord[] = [];
  const ctx = () => ({ input, steps });
  for (const s of def.steps) {
    const t0 = Date.now();
    if (s.if && !evalCondition(s.if, ctx())) { steps[s.id] = { output: null, status: "skipped" }; records.push({ id: s.id, action: s.action, status: "skipped", attempts: 0, ms: 0 }); continue; }
    const rendered = render(s.input ?? "{{input}}", ctx());
    const text = typeof rendered === "string" ? rendered : JSON.stringify(rendered ?? null);
    let attempts = 0, res: { output?: string; error?: string } = {};
    for (;;) {
      attempts++;
      res = await call(s.action, text);
      if (!res.error || attempts > (s.retries ?? 0)) break;
      await sleep((s.backoffMs ?? 1000) * 2 ** (attempts - 1));
    }
    const ms = Date.now() - t0;
    if (res.error) {
      records.push({ id: s.id, action: s.action, status: "failed", attempts, input: text.slice(0, 2000), error: res.error, ms });
      steps[s.id] = { output: null, error: res.error, status: "failed" };
      if ((s.onError ?? "fail") === "fail") return { ok: false, steps: records, error: `step '${s.id}' failed: ${res.error}` };
      continue;
    }
    let out: unknown = res.output ?? "";
    try { out = JSON.parse(String(res.output)); } catch { /* plain text output */ }
    steps[s.id] = { output: out, status: "succeeded" };
    records.push({ id: s.id, action: s.action, status: "succeeded", attempts, input: text.slice(0, 2000), output: String(res.output ?? "").slice(0, 2000), ms });
  }
  const last = [...def.steps].reverse().find((s) => steps[s.id]?.status === "succeeded");
  return { ok: true, steps: records, output: def.output !== undefined ? render(def.output, ctx()) : last ? steps[last.id].output : null };
}

// ---------------- cron ----------------
function field(spec: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new WorkflowError(`invalid cron field '${spec}'`);
    let lo = min, hi = max;
    if (m[1] !== "*") { const [a, b] = m[1].split("-").map(Number); lo = a; hi = b ?? (m[2] ? max : a); }
    const step = m[2] ? Number(m[2]) : 1;
    if (lo < min || hi > max || lo > hi || step < 1) throw new WorkflowError(`cron field '${spec}' is out of range (${min}–${max})`);
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}
/** Parses a 5-field cron expression (minute hour day-of-month month day-of-week), evaluated in UTC. */
export function parseCron(expr: string) {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new WorkflowError("a schedule must have 5 fields: minute hour day-of-month month day-of-week (UTC)");
  const [mi, h, dom, mo, dow] = [field(f[0], 0, 59), field(f[1], 0, 23), field(f[2], 1, 31), field(f[3], 1, 12), field(f[4].replace(/7/g, "0"), 0, 6)];
  const domStar = f[2] === "*", dowStar = f[4] === "*";
  return {
    next(after: Date): Date {
      const d = new Date(Math.floor(after.getTime() / 60_000) * 60_000 + 60_000);
      for (let i = 0; i < 366 * 24 * 60; i++) {
        const dayOk = domStar && dowStar ? true : domStar ? dow.has(d.getUTCDay()) : dowStar ? dom.has(d.getUTCDate()) : dom.has(d.getUTCDate()) || dow.has(d.getUTCDay());
        if (mo.has(d.getUTCMonth() + 1) && dayOk && h.has(d.getUTCHours()) && mi.has(d.getUTCMinutes())) return d;
        d.setTime(d.getTime() + 60_000);
      }
      throw new WorkflowError("this schedule never runs");
    },
  };
}
