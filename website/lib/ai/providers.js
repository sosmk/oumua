// AI provider adapters. Each converts the provider-neutral AiRequest to one vendor's wire format.
// They use an injected fetch so they run in Node, browsers and tests alike.
import { AiProviderError } from "./types.js";
const defaultFetch = (url, init) => fetch(url, init);
function retryableStatus(s) { return s === 408 || s === 409 || s === 429 || s >= 500; }
async function postJson(f, url, headers, body, signal, who) {
    let res;
    try {
        res = await f(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
    }
    catch (e) {
        if (signal.aborted)
            throw new AiProviderError(`${who} request aborted`, true);
        throw new AiProviderError(`${who} request failed: ${e instanceof Error ? e.message : String(e)}`, true);
    }
    const text = await res.text();
    let json = {};
    try {
        json = JSON.parse(text);
    }
    catch {
        if (res.ok)
            throw new AiProviderError(`${who} returned a non-JSON response`, true, res.status);
    }
    if (!res.ok) {
        const err = json.error;
        const msg = typeof err === "string" ? err : err?.message ?? text.slice(0, 300);
        throw new AiProviderError(`${who} HTTP ${res.status}: ${msg}`, retryableStatus(res.status), res.status);
    }
    return json;
}
// ---------------------------------------------------------------- Anthropic (Messages API)
export class AnthropicProvider {
    opts;
    name = "anthropic";
    constructor(opts) {
        this.opts = opts;
    }
    async complete(model, req, signal) {
        const part = (p) => {
            switch (p.type) {
                case "text": return { type: "text", text: p.text };
                case "tool_call": return { type: "tool_use", id: p.id, name: p.name, input: p.input ?? {} };
                case "tool_result": return { type: "tool_result", tool_use_id: p.id, content: p.content, ...(p.isError ? { is_error: true } : {}) };
            }
        };
        const body = {
            model, max_tokens: req.maxTokens, system: req.system,
            messages: req.messages.map((m) => ({ role: m.role, content: m.content.map(part) })),
            tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
            tool_choice: req.toolChoice === "auto" ? { type: "auto" } : { type: "tool", name: req.toolChoice.name },
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        };
        const base = (this.opts.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "");
        const json = await postJson(this.opts.fetch ?? defaultFetch, `${base}/v1/messages`, { "x-api-key": this.opts.apiKey, "anthropic-version": "2023-06-01" }, body, signal, "anthropic");
        const content = [];
        for (const c of json.content ?? []) {
            if (c.type === "text")
                content.push({ type: "text", text: String(c.text ?? "") });
            else if (c.type === "tool_use")
                content.push({ type: "tool_call", id: String(c.id), name: String(c.name), input: c.input });
        }
        const usage = (json.usage ?? {});
        return { content, usage: { inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens ?? 0 }, stopReason: String(json.stop_reason ?? "") };
    }
}
// ---------------------------------------------------------------- OpenAI (Chat Completions; also OpenAI-compatible servers)
export class OpenAIProvider {
    opts;
    name = "openai";
    constructor(opts) {
        this.opts = opts;
    }
    async complete(model, req, signal) {
        const messages = [{ role: "system", content: req.system }];
        for (const m of req.messages) {
            if (m.role === "assistant") {
                const text = m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
                const calls = m.content.filter((p) => p.type === "tool_call");
                messages.push({
                    role: "assistant", content: text || null,
                    ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}),
                });
            }
            else {
                for (const p of m.content) {
                    if (p.type === "tool_result")
                        messages.push({ role: "tool", tool_call_id: p.id, content: p.content });
                    else if (p.type === "text")
                        messages.push({ role: "user", content: p.text });
                }
            }
        }
        const body = {
            model, messages, max_completion_tokens: req.maxTokens,
            tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
            tool_choice: req.toolChoice === "auto" ? "auto" : { type: "function", function: { name: req.toolChoice.name } },
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        };
        const base = (this.opts.baseUrl ?? "https://api.openai.com").replace(/\/$/, "");
        const json = await postJson(this.opts.fetch ?? defaultFetch, `${base}/v1/chat/completions`, { authorization: `Bearer ${this.opts.apiKey}` }, body, signal, "openai");
        const choice = (json.choices ?? [])[0] ?? {};
        const msg = (choice.message ?? {});
        const content = [];
        if (msg.content)
            content.push({ type: "text", text: msg.content });
        for (const c of msg.tool_calls ?? []) {
            let input;
            try {
                input = JSON.parse(c.function.arguments || "{}");
            }
            catch {
                input = { __invalid: c.function.arguments };
            }
            content.push({ type: "tool_call", id: c.id, name: c.function.name, input });
        }
        const usage = (json.usage ?? {});
        return { content, usage: { inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 }, stopReason: String(choice.finish_reason ?? "") };
    }
}
// ---------------------------------------------------------------- Ollama (local models)
export class OllamaProvider {
    opts;
    name = "ollama";
    constructor(opts) {
        this.opts = opts;
    }
    async complete(model, req, signal) {
        const messages = [{ role: "system", content: req.system }];
        for (const m of req.messages) {
            if (m.role === "assistant") {
                const text = m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
                const calls = m.content.filter((p) => p.type === "tool_call");
                messages.push({ role: "assistant", content: text, ...(calls.length ? { tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.input ?? {} } })) } : {}) });
            }
            else {
                for (const p of m.content) {
                    if (p.type === "tool_result")
                        messages.push({ role: "tool", content: p.content });
                    else if (p.type === "text")
                        messages.push({ role: "user", content: p.text });
                }
            }
        }
        // Forced single-tool requests (ai task) use Ollama's JSON-schema structured output instead of tools.
        const forced = req.toolChoice !== "auto" ? req.tools.find((t) => t.name === req.toolChoice.name) : undefined;
        const body = {
            model, messages, stream: false,
            ...(forced ? { format: forced.inputSchema } : { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } })) }),
            options: { num_predict: req.maxTokens, ...(req.temperature !== undefined ? { temperature: req.temperature } : {}) },
        };
        const base = (this.opts.baseUrl ?? "http://127.0.0.1:11434").replace(/\/$/, "");
        const json = await postJson(this.opts.fetch ?? defaultFetch, `${base}/api/chat`, {}, body, signal, "ollama");
        const msg = (json.message ?? {});
        const content = [];
        if (msg.content)
            content.push({ type: "text", text: msg.content });
        (msg.tool_calls ?? []).forEach((c, i) => content.push({ type: "tool_call", id: `call_${i}`, name: c.function.name, input: c.function.arguments }));
        return { content, usage: { inputTokens: Number(json.prompt_eval_count ?? 0), outputTokens: Number(json.eval_count ?? 0) }, stopReason: String(json.done_reason ?? "") };
    }
}
/**
 * Deterministic provider for tests and offline development. Uses per-task scripted fixtures when present;
 * otherwise answers with the smallest value that satisfies the output schema.
 */
export class MockProvider {
    fixtures;
    name = "mock";
    requests = [];
    constructor(fixtures = {}) {
        this.fixtures = fixtures;
    }
    async complete(model, req, signal) {
        if (signal.aborted)
            throw new AiProviderError("mock request aborted", true);
        this.requests.push({ model, req: JSON.parse(JSON.stringify(req)) });
        const inputTokens = Math.ceil((req.system.length + JSON.stringify(req.messages).length) / 4);
        const queue = this.fixtures[req.taskName];
        const step = queue && queue.length ? queue.shift() : undefined;
        const respondTool = req.tools.find((t) => t.name === "respond");
        const wrapped = req.respondWrapped === true;
        let content;
        if (!step) {
            content = [{ type: "tool_call", id: `mock_${this.requests.length}`, name: "respond", input: synthesize(respondTool?.inputSchema ?? {}) }];
        }
        else if ("error" in step) {
            throw new AiProviderError(`mock error: ${step.error}`, step.retryable ?? false, 500);
        }
        else if ("text" in step) {
            content = [{ type: "text", text: step.text }];
        }
        else if ("call" in step) {
            content = step.call.map((c, i) => ({ type: "tool_call", id: `mock_${this.requests.length}_${i}`, name: c.name, input: c.input }));
        }
        else {
            content = [{ type: "tool_call", id: `mock_${this.requests.length}`, name: "respond", input: wrapped ? { value: step.respond } : step.respond }];
        }
        const outputTokens = Math.ceil(JSON.stringify(content).length / 4);
        return { content, usage: { inputTokens, outputTokens }, stopReason: "tool_use" };
    }
}
/** Smallest JSON value that satisfies a (subset) JSON schema. */
export function synthesize(schema) {
    if (Array.isArray(schema.anyOf)) {
        const opts = schema.anyOf;
        return opts.some((o) => o.type === "null") ? null : synthesize(opts[0]);
    }
    if (Array.isArray(schema.oneOf))
        return synthesize(schema.oneOf[0]);
    switch (schema.type) {
        case "string": return "mock";
        case "integer":
        case "number": return 0;
        case "boolean": return false;
        case "null": return null;
        case "array": return [];
        case "object": {
            const out = {};
            const props = (schema.properties ?? {});
            for (const k of schema.required ?? Object.keys(props))
                out[k] = synthesize(props[k] ?? {});
            return out;
        }
        default: return null;
    }
}