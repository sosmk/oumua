// Studio AI assistant. Uses the same provider abstraction (AiRouter) as the OUMUA AI runtime.
// Keys live only in the server environment. The assistant never writes files: it returns proposed
// edits that the user reviews as diffs and applies explicitly through the normal file API.
import { AiRouter, aiSettingsFromToml } from "../src/ai/router.js";
import type { AiRequest } from "../src/ai/types.js";
import { AiConfigError, AiProviderError } from "../src/ai/types.js";
import { costOf } from "../src/ai/runtime.js";
import type { App } from "./app.js";
import { str } from "./app.js";
import { now } from "./db.js";
import { HttpError } from "./http.js";

export const ASSIST_ACTIONS = ["explain", "generate", "refactor", "fix", "tests", "docs", "review", "ask"] as const;

const GUIDE = `You are the OUMUA Studio assistant. OUMUA is a statically typed language:
- let (immutable) / var (mutable); types Integer (64-bit), Float, String, Boolean, List<T>, Map<K,V>, Set<T>, T? (Optional), Result<T,E>, Task<T>
- functions: function name(p: T) -> R { }; lambdas: fn(x) => x * 2; no implicit Integer/Float conversion (.toFloat(), .toInteger())
- if is a statement; use match for values: match v { Some(x) => x, None => 0 }; ? propagates Result/Optional; ?? gives defaults
- classes with fields and methods (no inheritance), interfaces with implements, generics with interface bounds
- comments start with --, doc comments with ---; string interpolation "\${expr}"
- tests: test "name" { assertEqual(actual, expected) }
- AI: ai task name(p: T) -> Out { instructions: "..." } returns Task<Result<Out, AiError>>; tool function; ai agent with tools/approve/allow
Only use features listed here. Prefer small, correct changes.`;

const INSTRUCTIONS: Record<string, string> = {
  explain: "Explain what the selected code does, step by step, for a developer new to OUMUA. Do not propose edits.",
  generate: "Write the requested OUMUA code. Return complete file contents in edits.",
  refactor: "Refactor the code for clarity without changing behaviour. Return complete updated file contents in edits.",
  fix: "Explain the compiler diagnostics and fix them. Return complete updated file contents in edits.",
  tests: "Write OUMUA test blocks for the code. Put them in a file under tests/ and return it in edits.",
  docs: "Add --- doc comments to the public declarations. Return complete updated file contents in edits.",
  review: "Review the code and suggest improvements as a list in the explanation. Do not propose edits.",
  ask: "Answer the question about this project. Propose edits only if the user asks for a change.",
};

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    explanation: { type: "string" },
    edits: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"], additionalProperties: false } },
  },
  required: ["explanation", "edits"],
  additionalProperties: false,
};

export function registerAssistRoutes(app: App, env: (n: string) => string | undefined = (n) => process.env[n], opts: { limitFor?: (userId: string) => number | undefined } = {}) {
  const { router: r, db } = app;
  const model = env("OUMUA_ASSIST_MODEL") ?? env("OUMUA_AI_MODEL") ?? "mock:assistant";
  const defaultDaily = env("OUMUA_ASSIST_DAILY_TOKENS") ? Number(env("OUMUA_ASSIST_DAILY_TOKENS")) : undefined;
  // Per-user limit: the user's plan (billing) unless OUMUA_ASSIST_DAILY_TOKENS caps everyone lower.
  const limitOf = (userId: string) => Math.min(opts.limitFor?.(userId) ?? defaultDaily ?? 200_000, defaultDaily ?? Infinity);
  const dailyTokens = defaultDaily ?? 200_000;
  const settings = aiSettingsFromToml({});
  for (const [k, v] of Object.entries(env("OUMUA_AI_PRICING") ? JSON.parse(env("OUMUA_AI_PRICING")!) as Record<string, string> : {})) {
    const m = /^([\d.]+)\/([\d.]+)$/.exec(v); if (m) settings.pricing[k] = { input: Number(m[1]), output: Number(m[2]) };
  }
  settings.models.default = model;
  // OUMUA_ASSIST_MOCK_FIXTURES (development/testing only): scripted mock answers keyed by "assist.<action>".
  const mockFixtures = env("OUMUA_ASSIST_MOCK_FIXTURES") ? JSON.parse(env("OUMUA_ASSIST_MOCK_FIXTURES")!) : undefined;
  const router = new AiRouter({ settings, env, approve: async () => false, mockFixtures });

  const usedToday = (userId: string) => Number(db.get<{ n: number }>("SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS n FROM ai_usage WHERE user_id = ? AND created_at >= ?", userId, new Date(Date.now() - 864e5).toISOString())!.n);

  const configStatus = () => {
    let resolved: { provider: string; model: string } | null = null, problem: string | null = null;
    try { const x = router.resolve("default"); resolved = { provider: x.provider, model: x.model }; } catch (e) { problem = (e as Error).message; }
    return {
      model: resolved, problem, mock: resolved?.provider === "mock", dailyTokenLimit: dailyTokens,
      pricingConfigured: Object.keys(settings.pricing),
      keysPresent: { anthropic: !!env("ANTHROPIC_API_KEY"), openai: !!env("OPENAI_API_KEY") }, // presence only; values are never returned
    };
  };

  r.get("/api/assist/status", (ctx) => {
    const u = app.requireUser(ctx);
    let resolved: { provider: string; model: string } | null = null, problem: string | null = null;
    try { const x = router.resolve("default"); resolved = { provider: x.provider, model: x.model }; } catch (e) { problem = (e as Error).message; }
    return { model: resolved, problem, mock: resolved?.provider === "mock", usedTokens24h: usedToday(u.id), dailyTokenLimit: limitOf(u.id), actions: ASSIST_ACTIONS };
  });

  r.post("/api/assist", async (ctx) => {
    const u = app.requireVerified(ctx);
    app.limiter.check(`assist:${u.id}`, 30, 60_000);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const action = str(b, "action") as (typeof ASSIST_ACTIONS)[number];
    if (!ASSIST_ACTIONS.includes(action)) throw new HttpError(400, `action must be one of ${ASSIST_ACTIONS.join(", ")}`);
    const used = usedToday(u.id);
    const limit = limitOf(u.id);
    if (used >= limit) throw new HttpError(429, `daily assistant limit reached (${limit} tokens); it resets over the next 24 hours`);
    const files = (b.files && typeof b.files === "object" ? b.files : {}) as Record<string, string>;
    const context = Object.entries(files).slice(0, 12).map(([p, c]) => `--- file: ${p}\n${String(c).slice(0, 20_000)}`).join("\n\n");
    const user = [
      `Request: ${str(b, "prompt", { optional: true, max: 4000 }) || action}`,
      b.file ? `Current file: ${b.file}` : "",
      b.selection ? `Selected code:\n${String(b.selection).slice(0, 20_000)}` : "",
      Array.isArray(b.diagnostics) && b.diagnostics.length ? `Compiler diagnostics:\n${(b.diagnostics as unknown[]).slice(0, 50).map((d) => JSON.stringify(d)).join("\n")}` : "",
      context ? `Project files:\n${context}` : "",
    ].filter(Boolean).join("\n\n");
    const req: AiRequest = {
      taskName: `assist.${action}`,
      system: `${GUIDE}\n\nTask: ${INSTRUCTIONS[action]}\nAnswer by calling the 'respond' tool.`,
      messages: [{ role: "user", content: [{ type: "text", text: user }] }],
      tools: [{ name: "respond", description: "Return the explanation and any proposed file edits.", inputSchema: RESPONSE_SCHEMA }],
      toolChoice: { name: "respond" },
      maxTokens: 4096, temperature: 0.2,
    };
    let resolved;
    try { resolved = router.resolve("default"); } catch (e) { if (e instanceof AiConfigError) throw new HttpError(503, e.message); throw e; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const resp = await router.complete(resolved, req, controller.signal);
      const call = resp.content.find((p) => p.type === "tool_call" && p.name === "respond") as { input?: { explanation?: unknown; edits?: unknown } } | undefined;
      const input = call?.input ?? {};
      const explanation = typeof input.explanation === "string" ? input.explanation : resp.content.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("\n");
      let edits = Array.isArray(input.edits) ? (input.edits as { path?: unknown; content?: unknown }[]).filter((e) => typeof e.path === "string" && typeof e.content === "string").map((e) => ({ path: String(e.path), content: String(e.content) })) : [];
      if (action === "explain" || action === "review") edits = [];
      db.run("INSERT INTO ai_usage (user_id, feature, provider, model, input_tokens, output_tokens, cost_usd, ok, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
        u.id, `assist.${action}`, resolved.provider, resolved.model, resp.usage.inputTokens, resp.usage.outputTokens, costOf(resolved, resp.usage.inputTokens, resp.usage.outputTokens), now());
      return { explanation, edits, model: `${resolved.provider}:${resolved.model}`, mock: resolved.provider === "mock", usage: resp.usage, note: edits.length ? "Proposed changes are not applied until you approve them." : undefined };
    } catch (e) {
      if (e instanceof AiProviderError) {
        db.run("INSERT INTO ai_usage (user_id, feature, provider, model, input_tokens, output_tokens, cost_usd, ok, created_at) VALUES (?, ?, ?, ?, 0, 0, NULL, 0, ?)", u.id, `assist.${action}`, resolved.provider, resolved.model, now());
        throw new HttpError(502, `AI provider error: ${e.message}`);
      }
      throw e;
    } finally { clearTimeout(timer); }
  });

  r.get("/api/assist/usage", (ctx) => {
    const u = app.requireUser(ctx);
    return { used24h: usedToday(u.id), limit: limitOf(u.id), recent: db.all("SELECT feature, provider, model, input_tokens AS inputTokens, output_tokens AS outputTokens, cost_usd AS costUsd, ok, created_at AS createdAt FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 50", u.id) };
  });

  return { router, configStatus };
}
