import { DecodeError, decodeValue, descToJsonSchema } from "../runtime/typedesc.js";
import { NONE, OErr, OObject, OOk, OTask, OumuaPanic, toJson } from "../runtime/values.js";
import { AiConfigError, AiProviderError } from "./types.js";
export const RESPOND_TOOL = "respond";
const DEFAULT_MAX_TOKENS = 4096;
class AiFailure extends Error {
    kind;
    constructor(kind, message) {
        super(message);
        this.kind = kind;
    }
}
function isObjectDesc(d) { return Array.isArray(d) && (d[0] === "c" || d[0] === "m"); }
export function costOf(r, inTok, outTok) {
    return r.price ? (inTok * r.price.input + outTok * r.price.output) / 1e6 : null;
}
export function ledgerTotals(ledger) {
    let inputTokens = 0, outputTokens = 0, durationMs = 0, cost = 0, costKnown = true;
    for (const e of ledger) {
        inputTokens += e.inputTokens;
        outputTokens += e.outputTokens;
        durationMs += e.durationMs;
        if (e.costUsd === null)
            costKnown = false;
        else
            cost += e.costUsd;
    }
    return { calls: ledger.length, inputTokens, outputTokens, durationMs, costUsd: costKnown ? cost : null };
}
export async function runAi(vm, spec, instructions, args) {
    const classes = vm.program.classes;
    const errorClass = classes.find((c) => c.name === "AiError");
    const fail = (kind, message) => new OErr(errorClass ? new OObject(errorClass, [kind, message]) : `${kind}: ${message}`);
    const ai = vm.host.ai;
    if (!ai)
        return fail("disabled", "AI is not available in this run (start without --no-ai and configure a provider; see 'oumua doctor')");
    let steps = 0;
    try {
        let resolved;
        try {
            resolved = ai.resolve(spec.model);
        }
        catch (e) {
            if (e instanceof AiConfigError)
                throw new AiFailure("config", e.message);
            throw e;
        }
        if (spec.budgetUsd !== undefined && !resolved.price) {
            throw new AiFailure("config", `budgetUsd is set on '${spec.name}' but no pricing is configured for ${resolved.provider}:${resolved.model} (add it under [ai.pricing] in oumua.toml)`);
        }
        const value = await loop(vm, ai, spec, resolved, instructions, args, classes, () => ++steps);
        ai.audit?.({ type: "result", at: new Date(vm.host.now()).toISOString(), task: spec.name, ok: true, steps });
        return new OOk(value);
    }
    catch (e) {
        if (e instanceof AiFailure) {
            ai.audit?.({ type: "result", at: new Date(vm.host.now()).toISOString(), task: spec.name, ok: false, errorKind: e.kind, steps });
            return fail(e.kind, e.message);
        }
        throw e;
    }
}
async function loop(vm, ai, spec, resolved, instructions, args, classes, step) {
    // ----- schemas -----
    const outSchema = descToJsonSchema(spec.output, classes);
    const wrapped = !isObjectDesc(spec.output);
    const respondSchema = wrapped
        ? { type: "object", properties: { value: outSchema }, required: ["value"], additionalProperties: false }
        : outSchema;
    const tools = [{
            name: RESPOND_TOOL,
            description: "Return the final answer. Call this exactly once, when the work is complete.",
            inputSchema: respondSchema,
        }];
    for (const t of spec.tools) {
        const properties = {};
        for (const [n, d] of t.params)
            properties[n] = descToJsonSchema(d, classes);
        tools.push({ name: t.name, description: t.doc || `Tool '${t.name}'.`, inputSchema: { type: "object", properties, required: t.params.map((p) => p[0]), additionalProperties: false } });
    }
    const input = {};
    spec.params.forEach(([n], i) => { input[n] = toJson(args[i]); });
    const system = [
        instructions,
        "",
        spec.kind === "agent"
            ? `You may call the provided tools to gather information or act. When finished, call the '${RESPOND_TOOL}' tool with the final answer.`
            : `Call the '${RESPOND_TOOL}' tool with your answer.`,
        `The answer must match the '${RESPOND_TOOL}' tool's JSON schema exactly.`,
    ].join("\n");
    const messages = [{ role: "user", content: [{ type: "text", text: `Input (JSON):\n${JSON.stringify(input, null, 2)}` }] }];
    let invalidOutputs = 0;
    const maxModelCalls = spec.kind === "agent" ? spec.maxSteps + spec.retries : 1 + spec.retries;
    for (let call = 0; call < maxModelCalls; call++) {
        step();
        checkLimits(vm, ai, spec, resolved);
        const req = {
            taskName: spec.name, system, messages, tools,
            toolChoice: spec.kind === "task" ? { name: RESPOND_TOOL } : "auto",
            temperature: spec.temperature, maxTokens: spec.maxTokens ?? DEFAULT_MAX_TOKENS, respondWrapped: wrapped,
        };
        // Limits are enforced before each call; an answer already received is never discarded.
        const resp = await completeWithRetries(vm, ai, spec, resolved, req);
        const calls = resp.content.filter((p) => p.type === "tool_call");
        const respond = calls.find((c) => c.name === RESPOND_TOOL);
        let candidate;
        let haveCandidate = false;
        if (respond) {
            candidate = respond.input;
            haveCandidate = true;
        }
        else if (calls.length === 0) {
            // Providers without forced tool use may answer in text; accept a JSON object/array in the text.
            const text = resp.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
            const json = extractJson(text);
            if (json !== undefined) {
                candidate = json;
                haveCandidate = true;
            }
            else if (spec.kind === "agent" && !text.trim())
                throw new AiFailure("provider", "the model returned an empty response");
        }
        if (haveCandidate) {
            try {
                const raw = wrapped && candidate && typeof candidate === "object" && !Array.isArray(candidate) && "value" in candidate
                    ? candidate.value : candidate;
                return decodeValue(raw, spec.output, classes);
            }
            catch (e) {
                if (!(e instanceof DecodeError))
                    throw e;
                invalidOutputs++;
                if (invalidOutputs > spec.retries)
                    throw new AiFailure("invalid_output", `the model's answer did not match ${spec.name}'s output type after ${invalidOutputs} attempt(s): ${e.message}`);
                messages.push({ role: "assistant", content: resp.content.length ? resp.content : [{ type: "text", text: "(empty)" }] });
                const feedback = `Your answer did not match the required schema: ${e.message}. Call '${RESPOND_TOOL}' again with a corrected answer.`;
                messages.push({ role: "user", content: respond ? [{ type: "tool_result", id: respond.id, content: feedback, isError: true }] : [{ type: "text", text: feedback }] });
                continue;
            }
        }
        if (calls.length === 0) {
            invalidOutputs++;
            if (invalidOutputs > spec.retries)
                throw new AiFailure("invalid_output", `the model did not call '${RESPOND_TOOL}' with a structured answer`);
            messages.push({ role: "assistant", content: resp.content });
            messages.push({ role: "user", content: [{ type: "text", text: `Call the '${RESPOND_TOOL}' tool with your answer as JSON.` }] });
            continue;
        }
        // Agent tool calls.
        if (spec.kind === "task")
            throw new AiFailure("tool", `ai task '${spec.name}' has no tools, but the model called '${calls[0].name}'`);
        messages.push({ role: "assistant", content: resp.content });
        const results = [];
        for (const c of calls)
            results.push(await runTool(vm, ai, spec, c, classes));
        messages.push({ role: "user", content: results });
    }
    throw new AiFailure("max_steps", `'${spec.name}' did not produce an answer within ${spec.kind === "agent" ? `${spec.maxSteps} steps` : `${1 + spec.retries} attempts`}`);
}
function checkLimits(vm, ai, spec, resolved) {
    const totals = ledgerTotals(vm.aiLedger);
    const mine = ledgerTotals(vm.aiLedger.filter((e) => e.task === spec.name && e.provider === resolved.provider));
    if (spec.budgetUsd !== undefined && mine.costUsd !== null && mine.costUsd >= spec.budgetUsd) {
        throw new AiFailure("budget", `'${spec.name}' reached its budget of $${spec.budgetUsd} (spent $${mine.costUsd.toFixed(6)})`);
    }
    const lim = ai.limits;
    if (lim?.maxTotalTokens !== undefined && totals.inputTokens + totals.outputTokens >= lim.maxTotalTokens) {
        throw new AiFailure("budget", `run token limit reached (${lim.maxTotalTokens} tokens)`);
    }
    if (lim?.maxCostUsd !== undefined) {
        if (totals.costUsd === null)
            throw new AiFailure("config", "a run cost limit is set but pricing is not configured for every model used");
        if (totals.costUsd >= lim.maxCostUsd)
            throw new AiFailure("budget", `run cost limit reached ($${lim.maxCostUsd})`);
    }
}
async function completeWithRetries(vm, ai, spec, resolved, req) {
    let lastErr = "";
    let timedOut = false;
    for (let attempt = 0; attempt <= spec.retries; attempt++) {
        if (attempt > 0)
            await delay(vm, Math.min(8000, 250 * 2 ** (attempt - 1)));
        const started = vm.host.monotonic();
        const controller = new AbortController();
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => { controller.abort(); reject(new AiProviderError(`timed out after ${spec.timeoutMs}ms`, true)); }, spec.timeoutMs);
        });
        try {
            const resp = await Promise.race([ai.complete(resolved, req, controller.signal), timeout]);
            const durationMs = vm.host.monotonic() - started;
            record(vm, ai, spec, resolved, resp.usage.inputTokens, resp.usage.outputTokens, durationMs, true);
            return resp;
        }
        catch (e) {
            const durationMs = vm.host.monotonic() - started;
            if (e instanceof AiConfigError)
                throw new AiFailure("config", e.message);
            if (!(e instanceof AiProviderError))
                throw e;
            timedOut = /timed out/.test(e.message);
            lastErr = e.message;
            record(vm, ai, spec, resolved, 0, 0, durationMs, false, e.message);
            if (!e.retryable)
                break;
        }
        finally {
            clearTimeout(timer);
        }
    }
    throw new AiFailure(timedOut ? "timeout" : "provider", `${resolved.provider}:${resolved.model} failed: ${lastErr}`);
}
function record(vm, ai, spec, r, inTok, outTok, durationMs, ok, error) {
    const costUsd = costOf(r, inTok, outTok);
    vm.aiLedger.push({ task: spec.name, provider: r.provider, model: r.model, inputTokens: inTok, outputTokens: outTok, costUsd, durationMs, ok });
    ai.audit?.({ type: "call", at: new Date(vm.host.now()).toISOString(), task: spec.name, provider: r.provider, model: r.model, inputTokens: inTok, outputTokens: outTok, costUsd, durationMs, ok, error });
}
async function runTool(vm, ai, spec, call, classes) {
    const at = () => new Date(vm.host.now()).toISOString();
    const tool = spec.tools.find((t) => t.name === call.name);
    if (!tool)
        return { type: "tool_result", id: call.id, content: `Unknown tool '${call.name}'. Available: ${spec.tools.map((t) => t.name).join(", ") || "none"}.`, isError: true };
    // Validate the model-supplied arguments against the tool's declared OUMUA parameter types.
    const input = call.input && typeof call.input === "object" && !Array.isArray(call.input) ? call.input : {};
    const args = [];
    try {
        for (const [n, d] of tool.params)
            args.push(decodeValue(input[n], d, classes, `$.${n}`));
    }
    catch (e) {
        if (!(e instanceof DecodeError))
            throw e;
        ai.audit?.({ type: "tool", at: at(), agent: spec.name, tool: tool.name, approved: null, ok: false, durationMs: 0, error: e.message });
        return { type: "tool_result", id: call.id, content: `Invalid arguments: ${e.message}`, isError: true };
    }
    let approved = null;
    if (tool.approve) {
        approved = await ai.approve({ agent: spec.name, tool: tool.name, input });
        if (!approved) {
            ai.audit?.({ type: "tool", at: at(), agent: spec.name, tool: tool.name, approved: false, ok: false, durationMs: 0 });
            return { type: "tool_result", id: call.id, content: "The user denied this tool call. Do not retry it; continue without it.", isError: true };
        }
    }
    const fnDef = vm.program.functions[tool.fn];
    if (!fnDef || fnDef.arity !== tool.params.length)
        throw new OumuaPanic(`corrupt AI spec: tool '${tool.name}' does not match its function`);
    const started = vm.host.monotonic();
    let result = await vm.callFunction(tool.fn, args, new Set(spec.allow));
    if (result instanceof OTask)
        result = await vm.awaitTask(result);
    ai.audit?.({ type: "tool", at: at(), agent: spec.name, tool: tool.name, approved, ok: true, durationMs: vm.host.monotonic() - started });
    return { type: "tool_result", id: call.id, content: JSON.stringify(toJson(result === NONE ? null : result)) };
}
function delay(vm, ms) {
    return new Promise((r) => vm.host.setTimer(ms, r));
}
/** Finds the first JSON object or array in model text (handles ```json fences). */
export function extractJson(text) {
    const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
    const candidates = [fence?.[1], text];
    for (const c of candidates) {
        if (!c)
            continue;
        const t = c.trim();
        try {
            return JSON.parse(t);
        }
        catch { /* try a slice */ }
        for (const [open, close] of [["{", "}"], ["[", "]"]]) {
            const a = t.indexOf(open), b = t.lastIndexOf(close);
            if (a >= 0 && b > a) {
                try {
                    return JSON.parse(t.slice(a, b + 1));
                }
                catch { /* next */ }
            }
        }
    }
    return undefined;
}