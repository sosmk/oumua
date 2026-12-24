// Provider-neutral AI types shared by the runtime, the router and every provider adapter.

export type AiPart =
  | { type: "text"; text: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; content: string; isError?: boolean };

export interface AiMessage { role: "user" | "assistant"; content: AiPart[] }

export interface AiToolSchema { name: string; description: string; inputSchema: Record<string, unknown> }

export interface AiRequest {
  taskName: string;
  system: string;
  messages: AiMessage[];
  tools: AiToolSchema[];
  /** "required:<name>" forces a specific tool where the provider supports it. */
  toolChoice: "auto" | { name: string };
  temperature?: number;
  maxTokens: number;
  /** True when the final answer is wrapped as {"value": ...} because the output type is not an object. */
  respondWrapped?: boolean;
}

export interface AiResponse {
  content: AiPart[];
  usage: { inputTokens: number; outputTokens: number };
  stopReason: string;
}

/** A provider adapter. `model` is the provider's own model id. */
export interface AiProvider {
  readonly name: string;
  complete(model: string, req: AiRequest, signal: AbortSignal): Promise<AiResponse>;
}

export class AiProviderError extends Error {
  constructor(message: string, public retryable: boolean, public status?: number) { super(message); }
}

/** Raised by the router for configuration problems (unknown model, missing key...). */
export class AiConfigError extends Error {}

export interface ResolvedModel {
  provider: string;
  model: string;
  /** USD per million tokens; undefined when pricing is not configured. */
  price?: { input: number; output: number };
}

export interface ApprovalRequest { agent: string; tool: string; input: unknown }

export type AuditRecord =
  | { type: "call"; at: string; task: string; provider: string; model: string; inputTokens: number; outputTokens: number; costUsd: number | null; durationMs: number; ok: boolean; error?: string }
  | { type: "tool"; at: string; agent: string; tool: string; approved: boolean | null; ok: boolean; durationMs: number; error?: string }
  | { type: "result"; at: string; task: string; ok: boolean; errorKind?: string; steps: number };

/** What a host must provide for AI to work. Keys and network live here, never in the VM. */
export interface AiHost {
  resolve(modelSpec: string): ResolvedModel; // throws AiConfigError
  complete(resolved: ResolvedModel, req: AiRequest, signal: AbortSignal): Promise<AiResponse>;
  approve(req: ApprovalRequest): Promise<boolean>;
  audit?(rec: AuditRecord): void;
  limits?: { maxCostUsd?: number; maxTotalTokens?: number };
}

/** Per-run usage record kept by the VM (exposed as ai.usage()). */
export interface LedgerEntry { task: string; provider: string; model: string; inputTokens: number; outputTokens: number; costUsd: number | null; durationMs: number; ok: boolean }
