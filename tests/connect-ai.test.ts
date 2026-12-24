// "Connect AI" in Studio Desktop: real models for runs and the assistant, and a person's yes for tools.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { startLocalServer } from "../platform/local/server.js";
import { cleanUrl } from "../platform/local/ai.js";

const KEY = "sk-test-SECRET-abc123";
const TASK = `class Ticket {
    let title: String
    let priority: Integer
}
ai task classify(msg: String) -> Ticket { instructions: "Classify the message." }
match await classify("the app crashes when I log in") {
    Ok(t) => print("\${t.title} p\${t.priority}"),
    Err(e) => print("AI failed: \${e.message}"),
}
`;
const AGENT = `tool function refund(orderId: String, cents: Integer) -> Boolean {
    print("REFUNDING \${cents}")
    return true
}
ai agent support(message: String) -> String {
    instructions: "Help."
    tools: [refund]
    approve: [refund]
    maxSteps: 4
}
print(await support("refund me"))
`;
const TEST_FILE = `ai task name(msg: String) -> String { instructions: "x" }
test "stays scripted" {
    let n = await name("a")
    assert(n != "REAL")
}
`;

/** Stands in for Ollama and for an OpenAI-compatible service. */
async function fakeAi() {
  const seen: { url: string; auth: string; body: any }[] = [];
  let delay = 0, loop = false;
  const srv = http.createServer((q, r) => {
    let b = ""; q.on("data", (d) => (b += d)).on("end", async () => {
      const body = b ? JSON.parse(b) : null;
      seen.push({ url: q.url!, auth: q.headers.authorization ?? "", body });
      if (delay) await new Promise((f) => setTimeout(f, delay));
      const send = (code: number, j: unknown, h = {}) => { r.writeHead(code, { "content-type": "application/json", ...h }); r.end(JSON.stringify(j)); };
      if (q.url === "/api/tags") return send(200, { models: [{ name: "llama3.2" }] });
      if (q.url === "/moved/api/tags") return send(302, {}, { location: "/api/tags" });
      if (q.url === "/v1/models") return q.headers.authorization === `Bearer ${KEY}` ? send(200, { data: [{ id: "gpt-x" }] }) : send(401, { error: {} });
      if (q.url === "/api/chat") {
        if (body.model === "missing") return send(404, { error: "no" });
        const props = body.format?.properties ?? {}, tool = body.messages.find((m: any) => m.role === "tool");
        const content = props.title || body.format?.properties?.value?.properties?.title ? { title: "Login crash", priority: 1 } : props.ok ? { ok: true } : props.explanation ? { explanation: "It prints a ticket.", edits: [] } : { value: "REAL" };
        const value = body.format && props.value ? { value: content } : content;
        const done = { done: true, prompt_eval_count: 5, eval_count: 7 };
        if (body.format) return send(200, { message: { content: JSON.stringify(value) }, ...done });
        if (tool && !loop) { const respond = body.tools.find((t: any) => t.function.name === "respond"); const p = respond?.function.parameters.properties ?? {}; const said = `tool said: ${tool.content}`; return send(200, { message: respond ? { tool_calls: [{ function: { name: "respond", arguments: p.value ? { value: said } : { result: said } } }] } : { content: said }, ...done }); }
        return send(200, { message: { content: "", tool_calls: [{ function: { name: "refund", arguments: { orderId: "A1", cents: 1900 } } }] }, ...done });
      }
      send(404, {});
    });
  });
  await new Promise<void>((f) => srv.listen(0, "127.0.0.1", f));
  return { base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, seen, slow: (ms: number) => { delay = ms; }, close: () => { srv.closeAllConnections(); srv.close(); } };
}

describe("Connect AI", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-ai-"));
  let L: Awaited<ReturnType<typeof startLocalServer>>, F: Awaited<ReturnType<typeof fakeAi>>, cookie = "";
  const call = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(L.url + p, { method, headers: { cookie, "x-oumua-csrf": "1", "content-type": "application/json", origin: L.url }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, data: text ? JSON.parse(text) : null };
  };
  const run = async (src: string, mode = "run", onAsk?: (id: number, runId: string) => unknown, extra: Record<string, string> = {}) => {
    const s = await call("POST", "/api/runs", { mode, files: { "main.oum": src, ...extra }, entry: "main.oum" });
    assert.ok(s.data?.runId, s.text);
    const asked = new Set<number>();
    for (let i = 0; i < 600; i++) {
      const { data } = await call("GET", `/api/runs/${s.data.runId}`);
      for (const e of data.events) if (e.t === "ask" && !asked.has(e.id)) { asked.add(e.id); await onAsk?.(e.id, s.data.runId); }
      if (data.done) return { events: data.events as any[], out: data.events.filter((e: any) => e.t === "out" || e.t === "err").map((e: any) => e.s).join(""), ai: data.events.find((e: any) => e.t === "ai"), id: s.data.runId };
      await new Promise((f) => setTimeout(f, 50));
    }
    throw new Error("run did not finish");
  };
  const ollama = () => call("PUT", "/api/desktop/ai", { provider: "ollama", baseUrl: F.base, model: "llama3.2" });

  before(async () => {
    F = await fakeAi();
    L = await startLocalServer({ workspace: path.join(tmp, "ws"), dataDir: path.join(tmp, "data"), secretKey: "11".repeat(32) });
    cookie = (await fetch(L.authUrl, { redirect: "manual" })).headers.get("set-cookie")!.split(";")[0];
  });
  after(async () => { await L?.close(); F?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

  it("runs with labelled sample answers until an AI is connected", async () => {
    assert.deepEqual((await call("GET", "/api/desktop/info")).data.ai, { connected: false });
    const r = await run(TASK);
    assert.equal(r.ai.sample, true); assert.equal(r.ai.calls, 1);
    assert.equal(F.seen.length, 0);
  });

  it("lists models, tests the connection, and explains failures", async () => {
    assert.deepEqual((await call("POST", "/api/desktop/ai/models", { provider: "ollama", baseUrl: F.base })).data.models, ["llama3.2"]);
    assert.equal((await call("POST", "/api/desktop/ai/test", { provider: "ollama", baseUrl: F.base, model: "llama3.2" })).status, 200);
    const gone = await call("POST", "/api/desktop/ai/test", { provider: "ollama", baseUrl: F.base, model: "missing" });
    assert.equal(gone.status, 502); assert.match(gone.data.error, /ollama pull missing/);
    const off = await call("POST", "/api/desktop/ai/models", { provider: "ollama", baseUrl: "http://127.0.0.1:9" });
    assert.match(off.data.error, /Can't reach Ollama/);
    assert.equal((await call("POST", "/api/desktop/ai/models", { provider: "ollama", baseUrl: `${F.base}/moved` })).status, 502); // redirects are refused
  });

  it("uses the connected model for runs", async () => {
    assert.equal((await ollama()).status, 200);
    const r = await run(TASK);
    assert.match(r.out, /Login crash p1/, JSON.stringify(r.events));
    assert.deepEqual([r.ai.sample, r.ai.calls, r.ai.tokens], [false, 1, 12]);
  });

  it("overrides a model named in the project", async () => {
    const r = await run(TASK, "run", undefined, { "oumua.toml": '[package]\nname = "x"\nversion = "0.1.0"\nentry = "main.oum"\n[ai]\ndefault = "mock:demo"\n' });
    assert.match(r.out, /Login crash p1/);
  });

  it("asks before a gated tool runs, and does what the person says", async () => {
    const yes = await run(AGENT, "run", (id, run) => call("POST", `/api/runs/${run}/answer`, { id, yes: true }));
    const ask = yes.events.find((e) => e.t === "ask");
    assert.deepEqual([ask.agent, ask.tool, ask.input], ["support", "refund", { orderId: "A1", cents: 1900 }]);
    assert.match(yes.out, /REFUNDING 1900/);
    const no = await run(AGENT, "run", (id, run) => call("POST", `/api/runs/${run}/answer`, { id, yes: false }));
    assert.doesNotMatch(no.out, /REFUNDING/);
    assert.equal(no.events.find((e) => e.t === "answered").yes, false);
    assert.equal((await call("POST", `/api/runs/${no.id}/answer`, { id: ask.id, yes: true })).status, 409);
  });

  it("does not count waiting for the model or a person against the time limit", async () => {
    F.slow(6000);
    const r = await run(AGENT, "run", async (id, run) => { await new Promise((f) => setTimeout(f, 1000)); await call("POST", `/api/runs/${run}/answer`, { id, yes: true }); });
    F.slow(0);
    assert.match(r.out, /REFUNDING/); assert.equal(r.events.at(-1).t, "exit");
  });

  it("keeps tests scripted", async () => {
    const n = F.seen.length;
    const r = await run(TEST_FILE, "test");
    assert.equal(F.seen.length, n); assert.equal(r.events.some((e) => e.t === "ask"), false);
  });

  it("answers assistant questions with the same model", async () => {
    const st = (await call("GET", "/api/assist/status")).data;
    assert.deepEqual([st.own, st.model.model, st.mock], [true, "llama3.2", false]);
    const r = await call("POST", "/api/assist", { action: "explain", prompt: "", file: "main.oum", selection: "", files: { "main.oum": TASK }, diagnostics: [] });
    assert.match(r.data.explanation, /prints a ticket/); assert.equal(r.data.mock, false);
  });

  it("never shows the key, and sends it only to the address it was saved for", async () => {
    assert.equal((await call("PUT", "/api/desktop/ai", { provider: "openai", model: "gpt-x" })).status, 400); // no key yet
    const saved = await call("PUT", "/api/desktop/ai", { provider: "openai", baseUrl: F.base, model: "gpt-x", key: KEY });
    assert.equal(saved.data.hasKey, true);
    assert.doesNotMatch(saved.text + (await call("GET", "/api/desktop/info")).text + (await call("GET", "/api/desktop/ai")).text, /SECRET/);
    for (const f of fs.readdirSync(path.join(tmp, "data"), { recursive: true }) as string[]) { const p = path.join(tmp, "data", f); if (fs.statSync(p).isFile()) assert.doesNotMatch(fs.readFileSync(p, "latin1"), /SECRET/, f); }
    assert.deepEqual((await call("POST", "/api/desktop/ai/models", { provider: "openai", baseUrl: F.base })).data.models, ["gpt-x"]);
    const other = await fakeAi();
    try {
      await call("POST", "/api/desktop/ai/models", { provider: "openai", baseUrl: other.base });
      await call("POST", "/api/desktop/ai/test", { provider: "openai", baseUrl: other.base, model: "gpt-x" });
      assert.ok(other.seen.every((s) => !s.auth.includes("SECRET")));
    } finally { other.close(); }
    const r = await run(TASK); // the stand-in has no chat endpoint for this service, so the run fails
    assert.doesNotMatch(JSON.stringify(r.events), /SECRET/);
    assert.ok(F.seen.some((s) => s.url === "/v1/chat/completions" && s.auth === `Bearer ${KEY}`));
  });

  it("refuses addresses that would expose a key", () => {
    assert.throws(() => cleanUrl("openai", "http://example.com"), /https/);
    assert.throws(() => cleanUrl("openai", "https://u:p@example.com"), /plain address/);
    assert.equal(cleanUrl("openai", "https://example.com/v1/"), "https://example.com");
    assert.equal(cleanUrl("ollama", "192.168.1.5:11434"), "http://192.168.1.5:11434");
  });

  it("stops a program that keeps calling the model", async () => {
    await ollama();
    const n = F.seen.length;
    const r = await run(`ai task name(msg: String) -> String { instructions: "x" }\nlet mut n = 0\nwhile n < 400 { n = n + 1\n let _x = await name("a") }\nprint("got to the end")\n`.replace("let mut", "var"));
    assert.match(r.out, /got to the end/); // each refused call is an ordinary Err value
    assert.equal(F.seen.length - n, 200);
  });

  it("goes back to sample answers after disconnecting", async () => {
    assert.deepEqual((await call("DELETE", "/api/desktop/ai")).data, { connected: false });
    assert.equal((await run(TASK)).ai.sample, true);
  });
});
