// What the Studio assistant asks a model and how its answer is read. Shared by the web platform (assist.ts)
// and Studio Desktop (local/server.ts). It never writes files: edits are proposals the user reviews.
import type { AiRequest, AiResponse } from "../src/ai/types.js";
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

export type AssistAction = (typeof ASSIST_ACTIONS)[number];

export function assistRequest(b: Record<string, unknown>): { action: AssistAction; req: AiRequest } {
  const action = b.action as AssistAction;
  if (!ASSIST_ACTIONS.includes(action)) throw new HttpError(400, `action must be one of ${ASSIST_ACTIONS.join(", ")}`);
  const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
  if (prompt.length > 4000) throw new HttpError(400, "prompt must be at most 4000 characters");
  const files = (b.files && typeof b.files === "object" ? b.files : {}) as Record<string, string>;
  const context = Object.entries(files).slice(0, 12).map(([p, c]) => `--- file: ${p}\n${String(c).slice(0, 20_000)}`).join("\n\n");
  const user = [
    `Request: ${prompt || action}`,
    b.file ? `Current file: ${b.file}` : "",
    b.selection ? `Selected code:\n${String(b.selection).slice(0, 20_000)}` : "",
    Array.isArray(b.diagnostics) && b.diagnostics.length ? `Compiler diagnostics:\n${(b.diagnostics as unknown[]).slice(0, 50).map((d) => JSON.stringify(d)).join("\n")}` : "",
    context ? `Project files:\n${context}` : "",
  ].filter(Boolean).join("\n\n");
  return { action, req: {
    taskName: `assist.${action}`,
    system: `${GUIDE}\n\nTask: ${INSTRUCTIONS[action]}\nAnswer by calling the 'respond' tool.`,
    messages: [{ role: "user", content: [{ type: "text", text: user }] }],
    tools: [{ name: "respond", description: "Return the explanation and any proposed file edits.", inputSchema: RESPONSE_SCHEMA }],
    toolChoice: { name: "respond" },
    maxTokens: 4096, temperature: 0.2,
  } };
}

export function assistAnswer(action: AssistAction, resp: AiResponse): { explanation: string; edits: { path: string; content: string }[] } {
  const call = resp.content.find((p) => p.type === "tool_call" && p.name === "respond") as { input?: { explanation?: unknown; edits?: unknown } } | undefined;
  const text = resp.content.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("\n");
  let input = call?.input;
  // Ollama's structured output arrives as JSON text rather than a tool call.
  if (!input) { try { const j = JSON.parse(text); if (j && typeof j === "object") input = j; } catch { /* plain text answer */ } }
  const explanation = typeof input?.explanation === "string" ? input.explanation : text;
  const edits = action === "explain" || action === "review" || !Array.isArray(input?.edits) ? []
    : (input.edits as { path?: unknown; content?: unknown }[]).filter((e) => typeof e?.path === "string" && typeof e?.content === "string").map((e) => ({ path: String(e.path), content: String(e.content) }));
  return { explanation, edits };
}
