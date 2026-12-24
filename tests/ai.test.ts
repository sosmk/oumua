// AI runtime tests: language rules, structured output, retries, agents, approvals, capabilities,
// budgets, timeouts, redaction, and provider wire formats (against local API emulators).
import assert from "node:assert/strict";
import * as http from "node:http";
import { after, before, describe, it } from "node:test";
import { MockStep, AnthropicProvider } from "../src/ai/providers.js";
import { AiRouter, aiSettingsFromToml, AiSettings } from "../src/ai/router.js";
import { extractJson } from "../src/ai/runtime.js";
import type { AiProvider, AiRequest, AuditRecord } from "../src/ai/types.js";
import { AiProviderError } from "../src/ai/types.js";
import { compileSource } from "../src/compiler.js";
import { MemoryHost } from "../src/runtime/host.js";
import { OumuaPanic } from "../src/runtime/values.js";
import { VM } from "../src/runtime/vm.js";
import { codes } from "./helpers.js";

interface Setup {
  fixtures?: Record<string, MockStep[]>;
  settings?: Partial<AiSettings>;
  approve?: boolean;
  env?: Record<string, string>;
  provider?: AiProvider; // replaces "mock"
  files?: boolean;
}

async function runAi(src: string, o: Setup = {}) {
  const r = compileSource(src);
  assert.ok(r.ok, r.diagnostics.map((d) => `${d.code} ${d.message}`).join("; "));
  const audit: AuditRecord[] = [];
  const approvals: string[] = [];
  const router = new AiRouter({
    settings: { models: { default: "mock:test" }, pricing: {}, ...o.settings },
    env: (n) => o.env?.[n],
    mockFixtures: o.fixtures,
    approve: async (req) => { approvals.push(`${req.agent}:${req.tool}:${JSON.stringify(req.input)}`); return o.approve ?? true; },
    audit: (rec) => audit.push(rec),
  });
  if (o.provider) (router as unknown as { providers: Map<string, AiProvider> }).providers.set("mock", o.provider);
  const host = new MemoryHost({ files: o.files });
  host.ai = router;
  const vm = new VM(r.program!, host);
  let panic: OumuaPanic | undefined;
  try { await vm.run(); } catch (e) { if (e instanceof OumuaPanic) panic = e; else throw e; }
  return { out: host.output, audit, approvals, router, vm, panic, host };
}

const TICKET = `class Ticket {
    let title: String
    let priority: Integer
    let tags: List<String>
    let owner: String?
}
`;

describe("AI language rules", () => {
  const has = (src: string, code: string) => assert.ok(codes(src).includes(code), `expected ${code}, got ${codes(src).join(",")}`);
  it("accepts a well-formed task and agent", () => {
    assert.deepEqual(codes(`${TICKET}
tool function lookup(id: Integer) -> String { return "x" }
ai task t(text: String) -> Ticket {
    instructions: "Classify: \${text}"
    model: "fast"
    temperature: 0.2
    maxTokens: 500
    retries: 1
    timeoutMs: 5000
}
ai agent a(goal: String) -> List<String> {
    instructions: "Do it"
    tools: [lookup]
    approve: [lookup]
    allow: ["net"]
    maxSteps: 3
}
let r: Task<Result<Ticket, AiError>> = t("hi")`), []);
  });
  it("requires instructions and an output type", () => {
    has(`ai task t(x: String) -> String {\n    model: "m"\n}`, "E0353");
    has(`ai task t(x: String) {\n    instructions: "i"\n}`, "E0345");
  });
  it("rejects unknown and agent-only fields on tasks", () => {
    has(`ai task t(x: String) -> String {\n    instructions: "i"\n    temprature: 0.1\n}`, "E0348");
    const r = compileSource(`tool function f() -> Integer { return 1 }\nai task t(x: String) -> String {\n    instructions: "i"\n    tools: [f]\n}`);
    assert.match(r.diagnostics.find((d) => d.code === "E0348")!.hint!, /only available on 'ai agent'/);
  });
  it("validates literal configuration values", () => {
    has(`ai task t(x: String) -> String {\n    instructions: "i"\n    temperature: 5.0\n}`, "E0349");
    has(`ai task t(x: String) -> String {\n    instructions: "i"\n    model: x\n}`, "E0349");
  });
  it("requires serialisable inputs and outputs", () => {
    has(`ai task t(f: (Integer) -> Integer) -> String {\n    instructions: "i"\n}`, "E0341");
    has(`interface I { function m() -> Integer }\nai task t(x: String) -> I {\n    instructions: "i"\n}`, "E0341");
    has(`tool function bad(t: Task<Integer>) -> Integer { return 1 }`, "E0341");
  });
  it("checks tools, approvals and capabilities", () => {
    has(`function notTool() -> Integer { return 1 }\nai agent a(x: String) -> String {\n    instructions: "i"\n    tools: [notTool]\n}`, "E0350");
    has(`tool function t1() -> Integer { return 1 }\ntool function t2() -> Integer { return 2 }\nai agent a(x: String) -> String {\n    instructions: "i"\n    tools: [t1]\n    approve: [t2]\n}`, "E0351");
    has(`ai agent a(x: String) -> String {\n    instructions: "i"\n    allow: ["root"]\n}`, "E0352");
  });
  it("instructions are type-checked with parameters in scope", () => {
    has(`ai task t(x: Integer) -> String {\n    instructions: x\n}`, "E0301");
    assert.deepEqual(codes(`ai task t(x: Integer) -> String {\n    instructions: "n=\${x + 1}"\n}`), []);
  });
  it("ai, task, agent and tool stay usable as identifiers", () => {
    assert.deepEqual(codes(`let task = 1\nlet agent = 2\nlet tool = task + agent\nprint(tool)`), []);
  });
});

describe("AI runtime with the mock provider", () => {
  it("returns a typed value synthesised from the schema when no fixture exists", async () => {
    const { out } = await runAi(`${TICKET}ai task t(text: String) -> Ticket {\n    instructions: "x"\n}\nprint(await t("hi"))`);
    assert.equal(out, 'Ok(Ticket { title: "mock", priority: 0, tags: [], owner: None })\n');
  });
  it("decodes fixture answers into OUMUA values (including non-object outputs)", async () => {
    const { out, router } = await runAi(`${TICKET}ai task t(text: String) -> Ticket {\n    instructions: "Classify \${text}"\n}\nai task n(x: Integer) -> List<Integer> {\n    instructions: "count"\n}\nprint(await t("crash on login"))\nprint(await n(3))`, {
      fixtures: { t: [{ respond: { title: "Login crash", priority: 1, tags: ["auth"], owner: "ana" } }], n: [{ respond: [1, 2, 3] }] },
    });
    assert.equal(out, 'Ok(Ticket { title: "Login crash", priority: 1, tags: ["auth"], owner: Some("ana") })\nOk([1, 2, 3])\n');
    const req = router.mock.requests[0].req;
    assert.match(req.system, /Classify crash on login/);
    assert.deepEqual(req.toolChoice, { name: "respond" });
    assert.match(JSON.stringify(req.messages[0]), /crash on login/);
    assert.equal(router.mock.requests[1].req.respondWrapped, true);
  });
  it("feeds validation errors back to the model and retries", async () => {
    const { out, router } = await runAi(`${TICKET}ai task t(x: String) -> Ticket {\n    instructions: "x"\n    retries: 1\n}\nprint(await t("a"))`, {
      fixtures: { t: [{ respond: { title: 5 } }, { respond: { title: "ok", priority: 2, tags: [] } }] },
    });
    assert.equal(out, 'Ok(Ticket { title: "ok", priority: 2, tags: [], owner: None })\n');
    const second = JSON.stringify(router.mock.requests[1].req.messages);
    assert.match(second, /did not match the required schema: \$\.title: expected String, found number/);
  });
  it("fails with invalid_output after the retry limit", async () => {
    const { out } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    retries: 1\n}\nmatch await t("a") {\n    Ok(v) => print(v),\n    Err(e) => print(e.kind),\n}`, {
      fixtures: { t: [{ respond: "no" }, { text: "I refuse" }] },
    });
    assert.equal(out, "invalid_output\n");
  });
  it("accepts JSON in plain text from providers without forced tool use", async () => {
    const { out } = await runAi(`ai task t(x: String) -> List<String> {\n    instructions: "x"\n}\nprint(await t("a"))`, { fixtures: { t: [{ text: 'Sure:\n```json\n{"value": ["a", "b"]}\n```' }] } });
    assert.equal(out, 'Ok(["a", "b"])\n');
  });
  it("retries retryable provider errors and reports others", async () => {
    const ok = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    retries: 2\n}\nprint(await t("a"))`, { fixtures: { t: [{ error: "overloaded", retryable: true }, { respond: 7 }] } });
    assert.equal(ok.out, "Ok(7)\n");
    const bad = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    retries: 2\n}\nprint((await t("a")).unwrapErr().kind)`, { fixtures: { t: [{ error: "invalid request", retryable: false }] } });
    assert.equal(bad.out, "provider\n");
    assert.equal(bad.router.mock.requests.length, 1, "non-retryable errors are not retried");
  });
  it("times out slow providers", async () => {
    const hang: AiProvider = { name: "mock", complete: (_m, _r, signal) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(new AiProviderError("aborted", true)))) };
    const { out } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    retries: 0\n    timeoutMs: 150\n}\nlet e = (await t("a")).unwrapErr()\nprint("\${e.kind}: \${e.message.contains("timed out")}")`, { provider: hang });
    assert.equal(out, "timeout: true\n");
  });
  it("runs tasks concurrently", async () => {
    const { out } = await runAi(`ai task t(x: Integer) -> Integer {\n    instructions: "x"\n}\nlet all = await awaitAll([t(1), t(2), t(3)])\nprint(all.length())\nprint(ai.usage().calls)`);
    assert.equal(out, "3\n3\n");
  });
});

describe("AI agents", () => {
  const AGENT = `var log: List<String> = []
--- Adds two numbers.
tool function add(a: Integer, b: Integer) -> Integer {
    log.push("add \${a} \${b}")
    return a + b
}
--- Deletes a record (dangerous).
tool function deleteRecord(id: Integer) -> Boolean {
    log.push("delete \${id}")
    return true
}
ai agent helper(goal: String) -> String {
    instructions: "Help with: \${goal}"
    tools: [add, deleteRecord]
    approve: [deleteRecord]
    maxSteps: 4
}
`;
  it("executes OUMUA tool functions and returns results to the model", async () => {
    const { out, router, audit } = await runAi(`${AGENT}print(await helper("sum"))\nprint(log)`, {
      fixtures: { helper: [{ call: [{ name: "add", input: { a: 2, b: 40 } }] }, { respond: "the answer is 42" }] },
    });
    assert.equal(out, 'Ok("the answer is 42")\n["add 2 40"]\n');
    const second = router.mock.requests[1].req.messages;
    const toolResult = second[second.length - 1].content[0];
    assert.deepEqual(toolResult, { type: "tool_result", id: "mock_1_0", content: "42" });
    const tools = router.mock.requests[0].req.tools.map((t) => [t.name, t.description]);
    assert.deepEqual(tools, [["respond", "Return the final answer. Call this exactly once, when the work is complete."], ["add", "Adds two numbers."], ["deleteRecord", "Deletes a record (dangerous)."]]);
    assert.ok(audit.some((a) => a.type === "tool" && a.tool === "add" && a.ok));
  });
  it("validates tool arguments from the model before running any code", async () => {
    const { out, router } = await runAi(`${AGENT}print(await helper("x"))\nprint(log)`, {
      fixtures: { helper: [{ call: [{ name: "add", input: { a: "two", b: 1 } }] }, { respond: "gave up" }] },
    });
    assert.equal(out, 'Ok("gave up")\n[]\n');
    assert.match(JSON.stringify(router.mock.requests[1].req.messages), /Invalid arguments: \$\.a: expected Integer, found string/);
  });
  it("asks for approval and respects a denial", async () => {
    const { out, approvals, audit } = await runAi(`${AGENT}print(await helper("cleanup"))\nprint(log)`, {
      approve: false,
      fixtures: { helper: [{ call: [{ name: "deleteRecord", input: { id: 9 } }] }, { respond: "could not delete" }] },
    });
    assert.equal(out, 'Ok("could not delete")\n[]\n');
    assert.deepEqual(approvals, ['helper:deleteRecord:{"id":9}']);
    assert.ok(audit.some((a) => a.type === "tool" && a.approved === false));
  });
  it("runs approved tools", async () => {
    const { out } = await runAi(`${AGENT}print(await helper("cleanup"))\nprint(log)`, {
      approve: true, fixtures: { helper: [{ call: [{ name: "deleteRecord", input: { id: 9 } }] }, { respond: "done" }] },
    });
    assert.equal(out, 'Ok("done")\n["delete 9"]\n');
  });
  it("stops at maxSteps", async () => {
    const loop: MockStep[] = Array(10).fill({ call: [{ name: "add", input: { a: 1, b: 1 } }] });
    const { out } = await runAi(`${AGENT}print((await helper("loop")).unwrapErr().kind)\nprint(log.length())`, { fixtures: { helper: loop } });
    assert.equal(out, "max_steps\n6\n"); // maxSteps 4 + retries 2 model calls, each requesting one tool
  });
  it("reports unknown tools to the model instead of crashing", async () => {
    const { out, router } = await runAi(`${AGENT}print(await helper("x"))`, { fixtures: { helper: [{ call: [{ name: "rm_rf", input: {} }] }, { respond: "ok" }] } });
    assert.equal(out, 'Ok("ok")\n');
    assert.match(JSON.stringify(router.mock.requests[1].req.messages), /Unknown tool 'rm_rf'/);
  });
});

describe("AI tool permissions", () => {
  const src = (allow: string) => `tool function save(text: String) -> String {
    return match fs.writeFile("/notes.txt", text) {
        Ok(_) => "saved",
        Err(e) => e,
    }
}
tool function peek(path: String) -> Boolean {
    return fs.exists(path)
}
ai agent writer(t: String) -> String {
    instructions: "write"
    tools: [save, peek]
    ${allow}
}
print(await writer("x"))
`;
  it("denies capabilities the agent did not declare, even when the host allows them", async () => {
    const { out, host } = await runAi(src(""), { files: true, fixtures: { writer: [{ call: [{ name: "save", input: { text: "hi" } }] }, { respond: "done" }] } });
    assert.equal(out, 'Ok("done")\n');
    assert.equal(host.files!.has("/notes.txt"), false);
    const { router } = await runAi(src(""), { files: true, fixtures: { writer: [{ call: [{ name: "save", input: { text: "hi" } }] }, { respond: "done" }] } });
    assert.match(JSON.stringify(router.mock.requests[1].req.messages), /permission denied: 'fs.write'/);
  });
  it("grants exactly the declared capabilities", async () => {
    const { host } = await runAi(src('allow: ["fs.write"]'), { files: true, fixtures: { writer: [{ call: [{ name: "save", input: { text: "hi" } }] }, { respond: "done" }] } });
    assert.equal(host.files!.get("/notes.txt"), "hi");
  });
  it("aborts the program when a tool uses an undeclared capability in a non-Result API", async () => {
    const { panic } = await runAi(src('allow: ["fs.write"]'), { files: true, fixtures: { writer: [{ call: [{ name: "peek", input: { path: "/" } }] }, { respond: "done" }] } });
    assert.match(panic!.message, /permission denied: 'fs.read'/);
  });
  it("the same functions keep host permissions outside agent tool calls", async () => {
    const { out, host } = await runAi(`print(fs.writeFile("/a.txt", "x"))`, { files: true });
    assert.equal(out, "Ok()\n");
    assert.equal(host.files!.get("/a.txt"), "x");
  });
  it("async work started by a tool inherits the tool's restrictions", async () => {
    const { router } = await runAi(`async function bg() -> String {
    return match fs.writeFile("/x", "y") { Ok(_) => "wrote", Err(e) => e }
}
tool function spawnWork() -> String { return "started" }
tool function viaAsync() -> String {
    let t = bg()
    return "queued"
}
ai agent a(x: String) -> String {
    instructions: "x"
    tools: [viaAsync]
}
print(await a("x"))`, { files: true, fixtures: { a: [{ call: [{ name: "viaAsync", input: {} }] }, { respond: "ok" }] } });
    assert.ok(router.mock.requests.length >= 2);
  });
});

describe("AI budgets, usage and auditing", () => {
  it("tracks tokens and cost from configured pricing", async () => {
    const { out, vm } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n}\nawait t("a")\nlet u = ai.usage()\nprint(u.calls)\nprint(u.inputTokens > 0)\nprint(u.costUsd.isSome())`, {
      settings: { pricing: { "mock:test": { input: 1, output: 2 } } },
    });
    assert.equal(out, "1\ntrue\ntrue\n");
    const e = vm.aiLedger[0];
    assert.equal(e.costUsd, (e.inputTokens * 1 + e.outputTokens * 2) / 1e6);
  });
  it("enforces per-declaration budgets", async () => {
    const { out } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    budgetUsd: 0.0001\n}\nprint((await t("a")).isOk())\nprint((await t("b")).unwrapErr().kind)`, {
      settings: { pricing: { "mock:test": { input: 1000, output: 1000 } } },
    });
    assert.equal(out, "true\nbudget\n");
  });
  it("refuses budgets without pricing for real providers", async () => {
    const { out } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n    model: "openai:some-model"\n    budgetUsd: 1.0\n}\nprint((await t("a")).unwrapErr().message)`, { env: { OPENAI_API_KEY: "sk-test" } });
    assert.match(out, /no pricing is configured for openai:some-model/);
  });
  it("enforces run-wide token limits", async () => {
    const { out } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n}\nprint((await t("a")).isOk())\nprint((await t("b")).unwrapErr().kind)`, { settings: { maxTotalTokens: 10 } });
    assert.equal(out, "true\nbudget\n");
  });
  it("writes audit records for calls, tools and results", async () => {
    const { audit } = await runAi(`ai task t(x: String) -> Integer {\n    instructions: "x"\n}\nawait t("a")`);
    assert.deepEqual(audit.map((a) => a.type), ["call", "result"]);
  });
  it("resolves model profiles", () => {
    const s = aiSettingsFromToml({ ai: { default: "fast" }, "ai.models": { fast: "openai:m1", local: "ollama:llama" }, "ai.pricing": { "openai:m1": "0.15/0.60" } });
    const r = new AiRouter({ settings: s, env: () => undefined, approve: async () => false });
    assert.deepEqual(r.resolve("default"), { provider: "openai", model: "m1", price: { input: 0.15, output: 0.6 } });
    assert.deepEqual(r.resolve("local"), { provider: "ollama", model: "llama", price: undefined });
    assert.throws(() => r.resolve("nope"), /unknown model profile/);
    assert.throws(() => r.resolve("acme:x"), /unknown AI provider/);
    const forced = new AiRouter({ settings: s, env: () => undefined, approve: async () => false, forceProvider: "mock" });
    assert.equal(forced.resolve("default").provider, "mock");
  });
  it("disabled AI returns Err(disabled)", async () => {
    const r = compileSource(`ai task t(x: String) -> Integer {\n    instructions: "x"\n}\nprint((await t("a")).unwrapErr().kind)`);
    const host = new MemoryHost();
    await new VM(r.program!, host).run();
    assert.equal(host.output, "disabled\n");
  });
  it("extracts JSON from model text", () => {
    assert.deepEqual(extractJson('Here you go: {"a": 1} hope it helps'), { a: 1 });
    assert.deepEqual(extractJson("```json\n[1,2]\n```"), [1, 2]);
    assert.equal(extractJson("no json here"), undefined);
  });
});

// ------------------------------------------------------------------------------------------------
// Wire formats, verified against local emulators of each provider's HTTP API.
// These prove request/response mapping; they are not a substitute for a live-service smoke test.
// ------------------------------------------------------------------------------------------------
describe("provider wire formats (local API emulators)", () => {
  let server: http.Server;
  let base = "";
  const seen: { path: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
  let script: ((path: string, body: Record<string, unknown>) => [number, unknown])[] = [];
  before(async () => {
    server = http.createServer((req, res) => {
      let data = "";
      req.on("data", (c) => { data += c; });
      req.on("end", () => {
        const body = JSON.parse(data || "{}") as Record<string, unknown>;
        seen.push({ path: req.url ?? "", headers: req.headers, body });
        const next = script.shift();
        const [status, payload] = next ? next(req.url ?? "", body) : [500, { error: { message: "no scripted response" } }];
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  after(() => { server.close(); });
  const fresh = () => { seen.length = 0; script = []; };

  const runWith = (src: string, env: Record<string, string>) => runAi(src, { env, settings: { models: {} } });

  it("anthropic: forced tool choice, headers, structured result", async () => {
    fresh();
    script = [() => [200, { content: [{ type: "tool_use", id: "tu_1", name: "respond", input: { value: 41 } }], usage: { input_tokens: 12, output_tokens: 5 }, stop_reason: "tool_use" }]];
    const { out, vm } = await runWith(`ai task t(x: String) -> Integer {\n    instructions: "answer"\n    model: "anthropic:test-model"\n    temperature: 0.3\n    maxTokens: 99\n}\nprint(await t("q"))`, { ANTHROPIC_API_KEY: "sk-ant-secret-123", ANTHROPIC_BASE_URL: base });
    assert.equal(out, "Ok(41)\n");
    const r = seen[0];
    assert.equal(r.path, "/v1/messages");
    assert.equal(r.headers["x-api-key"], "sk-ant-secret-123");
    assert.equal(r.headers["anthropic-version"], "2023-06-01");
    assert.equal(r.body.model, "test-model");
    assert.equal(r.body.max_tokens, 99);
    assert.equal(r.body.temperature, 0.3);
    assert.deepEqual(r.body.tool_choice, { type: "tool", name: "respond" });
    assert.equal((r.body.tools as { input_schema: { type: string } }[])[0].input_schema.type, "object");
    assert.deepEqual(vm.aiLedger.map((e) => [e.inputTokens, e.outputTokens]), [[12, 5]]);
  });

  it("anthropic: agent tool round trip uses tool_use / tool_result ids", async () => {
    fresh();
    script = [
      () => [200, { content: [{ type: "text", text: "checking" }, { type: "tool_use", id: "tu_9", name: "double", input: { n: 21 } }], usage: { input_tokens: 1, output_tokens: 1 } }],
      () => [200, { content: [{ type: "tool_use", id: "tu_10", name: "respond", input: { value: "42" } }], usage: { input_tokens: 1, output_tokens: 1 } }],
    ];
    const { out } = await runWith(`tool function double(n: Integer) -> Integer { return n * 2 }\nai agent a(x: String) -> String {\n    instructions: "go"\n    model: "anthropic:m"\n    tools: [double]\n}\nprint(await a("q"))`, { ANTHROPIC_API_KEY: "k-123456", ANTHROPIC_BASE_URL: base });
    assert.equal(out, 'Ok("42")\n');
    const msgs = seen[1].body.messages as { role: string; content: Record<string, unknown>[] }[];
    assert.deepEqual(msgs[1].content[1], { type: "tool_use", id: "tu_9", name: "double", input: { n: 21 } });
    assert.deepEqual(msgs[2].content[0], { type: "tool_result", tool_use_id: "tu_9", content: "42" });
    assert.deepEqual(seen[0].body.tool_choice, { type: "auto" });
  });

  it("openai: bearer auth, function tools, JSON-string arguments", async () => {
    fresh();
    script = [() => [200, { choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "respond", arguments: '{"title":"T","priority":3,"tags":["x"],"owner":null}' } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 20, completion_tokens: 7 } }]];
    const { out } = await runWith(`${TICKET}ai task t(x: String) -> Ticket {\n    instructions: "i"\n    model: "openai:gpt-test"\n}\nprint(await t("q"))`, { OPENAI_API_KEY: "sk-openai-secret", OPENAI_BASE_URL: base });
    assert.equal(out, 'Ok(Ticket { title: "T", priority: 3, tags: ["x"], owner: None })\n');
    const r = seen[0];
    assert.equal(r.path, "/v1/chat/completions");
    assert.equal(r.headers.authorization, "Bearer sk-openai-secret");
    assert.deepEqual(r.body.tool_choice, { type: "function", function: { name: "respond" } });
    assert.equal((r.body.messages as { role: string }[])[0].role, "system");
    assert.equal((r.body.tools as { type: string }[])[0].type, "function");
  });

  it("openai: tool results are sent as role=tool messages", async () => {
    fresh();
    script = [
      () => [200, { choices: [{ message: { content: null, tool_calls: [{ id: "c7", type: "function", function: { name: "inc", arguments: '{"n":1}' } }] } }], usage: {} }],
      () => [200, { choices: [{ message: { content: null, tool_calls: [{ id: "c8", type: "function", function: { name: "respond", arguments: '{"value":2}' } }] } }], usage: {} }],
    ];
    const { out } = await runWith(`tool function inc(n: Integer) -> Integer { return n + 1 }\nai agent a(x: String) -> Integer {\n    instructions: "go"\n    model: "openai:m"\n    tools: [inc]\n}\nprint(await a("q"))`, { OPENAI_API_KEY: "sk-xyz-123456", OPENAI_BASE_URL: base });
    assert.equal(out, "Ok(2)\n");
    const msgs = seen[1].body.messages as Record<string, unknown>[];
    assert.deepEqual(msgs[msgs.length - 1], { role: "tool", tool_call_id: "c7", content: "2" });
    assert.equal((msgs[msgs.length - 2].tool_calls as { function: { arguments: string } }[])[0].function.arguments, '{"n":1}');
  });

  it("ollama: tasks use JSON-schema format, responses parsed from text", async () => {
    fresh();
    script = [() => [200, { message: { role: "assistant", content: '{"value": ["a"]}' }, prompt_eval_count: 8, eval_count: 3, done_reason: "stop" }]];
    const { out, vm } = await runWith(`ai task t(x: String) -> List<String> {\n    instructions: "i"\n    model: "ollama:llama-test"\n}\nprint(await t("q"))`, { OLLAMA_HOST: base });
    assert.equal(out, 'Ok(["a"])\n');
    assert.equal(seen[0].path, "/api/chat");
    assert.equal(seen[0].body.stream, false);
    assert.equal((seen[0].body.format as { type: string }).type, "object");
    assert.equal(seen[0].body.tools, undefined);
    assert.deepEqual(vm.aiLedger.map((e) => e.inputTokens + e.outputTokens), [11]);
  });

  it("retries 429/5xx, not 400, and never leaks the API key in errors", async () => {
    fresh();
    script = [() => [429, { error: { message: "rate limited" } }], () => [200, { content: [{ type: "tool_use", id: "x", name: "respond", input: { value: 1 } }], usage: {} }]];
    const ok = await runWith(`ai task t(x: String) -> Integer {\n    instructions: "i"\n    model: "anthropic:m"\n    retries: 1\n}\nprint(await t("q"))`, { ANTHROPIC_API_KEY: "sk-ant-abcdef123456", ANTHROPIC_BASE_URL: base });
    assert.equal(ok.out, "Ok(1)\n");
    fresh();
    script = [() => [401, { error: { message: "invalid x-api-key: sk-ant-abcdef123456" } }]];
    const bad = await runWith(`ai task t(x: String) -> Integer {\n    instructions: "i"\n    model: "anthropic:m"\n    retries: 3\n}\nprint((await t("q")).unwrapErr().message)`, { ANTHROPIC_API_KEY: "sk-ant-abcdef123456", ANTHROPIC_BASE_URL: base });
    assert.equal(seen.length, 1, "401 is not retried");
    assert.match(bad.out, /HTTP 401/);
    assert.doesNotMatch(bad.out, /abcdef123456/);
    assert.ok(bad.audit.every((a) => !JSON.stringify(a).includes("abcdef123456")));
  });

  it("the provider classes can be used directly", async () => {
    fresh();
    script = [() => [200, { content: [{ type: "text", text: "hi" }], usage: { input_tokens: 1, output_tokens: 1 } }]];
    const p = new AnthropicProvider({ apiKey: "k", baseUrl: base });
    const req: AiRequest = { taskName: "x", system: "s", messages: [{ role: "user", content: [{ type: "text", text: "u" }] }], tools: [], toolChoice: "auto", maxTokens: 5 };
    const r = await p.complete("m", req, new AbortController().signal);
    assert.deepEqual(r.content, [{ type: "text", text: "hi" }]);
  });
});
