// The AI router: resolves model names, owns provider instances and API keys, redacts secrets,
// and implements AiHost for a runtime host. Keys come only from the environment (or a host-provided
// secret store); they are never written to bytecode, logs, audit records or error messages.
import { AnthropicProvider, FetchLike, MockProvider, MockStep, OllamaProvider, OpenAIProvider } from "./providers.js";
import { AiConfigError, AiHost, AiProvider, AiProviderError, AiRequest, AiResponse, ApprovalRequest, AuditRecord, ResolvedModel } from "./types.js";

export const PROVIDERS = ["anthropic", "openai", "ollama", "mock"] as const;

export interface AiSettings {
  /** profile name -> "provider:model" (the profile "default" is used when a declaration has no model) */
  models: Record<string, string>;
  /** "provider:model" -> USD per million tokens */
  pricing: Record<string, { input: number; output: number }>;
  maxCostUsd?: number;
  maxTotalTokens?: number;
}

export interface RouterOptions {
  settings: AiSettings;
  env: (name: string) => string | undefined;
  fetch?: FetchLike;
  approve: (req: ApprovalRequest) => Promise<boolean>;
  audit?: (rec: AuditRecord) => void;
  /** Route every model to this provider (e.g. "mock" under `oumua test`). */
  forceProvider?: string;
  mockFixtures?: Record<string, MockStep[]>;
}

/** Parses the [ai], [ai.models] and [ai.pricing] tables of oumua.toml. */
export function aiSettingsFromToml(raw: Record<string, Record<string, unknown>>): AiSettings {
  const ai = raw["ai"] ?? {};
  const models: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw["ai.models"] ?? {})) if (typeof v === "string") models[k] = v;
  if (typeof ai.default === "string") models.default ??= ai.default;
  const pricing: AiSettings["pricing"] = {};
  for (const [k, v] of Object.entries(raw["ai.pricing"] ?? {})) {
    const m = typeof v === "string" ? /^\s*([\d.]+)\s*\/\s*([\d.]+)\s*$/.exec(v) : null;
    if (!m) throw new AiConfigError(`[ai.pricing] "${k}" must look like "3.00/15.00" (USD per million input/output tokens)`);
    pricing[k] = { input: Number(m[1]), output: Number(m[2]) };
  }
  const num = (x: unknown) => (typeof x === "number" ? x : undefined);
  return { models, pricing, maxCostUsd: num(ai.maxCostUsd), maxTotalTokens: num(ai.maxTotalTokens) };
}

export class AiRouter implements AiHost {
  private providers = new Map<string, AiProvider>();
  private secrets: string[] = [];
  readonly mock: MockProvider;
  limits: AiHost["limits"];

  constructor(private opts: RouterOptions) {
    this.mock = new MockProvider(opts.mockFixtures ?? {});
    this.providers.set("mock", this.mock);
    this.limits = { maxCostUsd: opts.settings.maxCostUsd, maxTotalTokens: opts.settings.maxTotalTokens };
  }

  resolve(spec: string): ResolvedModel {
    let target = spec;
    const seen = new Set<string>();
    while (!target.includes(":")) {
      if (seen.has(target)) throw new AiConfigError(`model profile '${spec}' refers to itself`);
      seen.add(target);
      const next = this.opts.settings.models[target] ?? (target === "default" ? this.opts.env("OUMUA_AI_MODEL") : undefined);
      if (!next) {
        throw new AiConfigError(target === "default"
          ? "no default AI model is configured. Set OUMUA_AI_MODEL (e.g. anthropic:<model-id>) or add `default = \"provider:model\"` under [ai] in oumua.toml"
          : `unknown model profile '${target}'. Define it under [ai.models] in oumua.toml, or use "provider:model"`);
      }
      target = next;
    }
    const i = target.indexOf(":");
    let provider = target.slice(0, i), model = target.slice(i + 1);
    if (!PROVIDERS.includes(provider as (typeof PROVIDERS)[number])) throw new AiConfigError(`unknown AI provider '${provider}' (supported: ${PROVIDERS.join(", ")})`);
    if (!model) throw new AiConfigError(`missing model id in '${target}'`);
    const price = this.opts.settings.pricing[`${provider}:${model}`];
    if (this.opts.forceProvider) { model = `${provider}:${model}`; provider = this.opts.forceProvider; }
    return { provider, model, price: provider === "mock" ? price ?? { input: 0, output: 0 } : price };
  }

  private provider(name: string): AiProvider {
    const existing = this.providers.get(name);
    if (existing) return existing;
    const env = this.opts.env;
    const key = (v: string) => {
      const k = env(v);
      if (!k) throw new AiConfigError(`${v} is not set. Create a key with the provider and export it, e.g. export ${v}=...`);
      this.secrets.push(k);
      return k;
    };
    let p: AiProvider;
    switch (name) {
      case "anthropic": p = new AnthropicProvider({ apiKey: key("ANTHROPIC_API_KEY"), baseUrl: env("ANTHROPIC_BASE_URL"), fetch: this.opts.fetch }); break;
      case "openai": p = new OpenAIProvider({ apiKey: key("OPENAI_API_KEY"), baseUrl: env("OPENAI_BASE_URL"), fetch: this.opts.fetch }); break;
      case "ollama": p = new OllamaProvider({ baseUrl: env("OLLAMA_HOST"), fetch: this.opts.fetch }); break;
      default: throw new AiConfigError(`unknown AI provider '${name}'`);
    }
    this.providers.set(name, p);
    return p;
  }

  async complete(r: ResolvedModel, req: AiRequest, signal: AbortSignal): Promise<AiResponse> {
    const p = this.provider(r.provider);
    try {
      return await p.complete(r.model, req, signal);
    } catch (e) {
      if (e instanceof AiProviderError) throw new AiProviderError(this.redact(e.message), e.retryable, e.status);
      if (e instanceof AiConfigError) throw e;
      throw new AiProviderError(this.redact(e instanceof Error ? e.message : String(e)), true);
    }
  }

  approve(req: ApprovalRequest) { return this.opts.approve(req); }

  audit(rec: AuditRecord) {
    if (!this.opts.audit) return;
    const clean = JSON.parse(this.redact(JSON.stringify(rec))) as AuditRecord;
    this.opts.audit(clean);
  }

  /** Removes any known secret from text. */
  redact(text: string): string {
    let out = text;
    for (const s of this.secrets) if (s.length >= 6) out = out.split(s).join("[redacted]");
    return out.replace(/(sk-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/g, "$1…[redacted]");
  }
}
