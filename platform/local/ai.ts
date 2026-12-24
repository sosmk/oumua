// "Connect AI" in Studio Desktop: which model runs use, where it lives, and the user's key.
// The key is encrypted with the OS keychain when there is one, is sent only to the address it was saved
// for, and is never returned to the page or given to a running program (platform/runner/service.ts).
import { AiRouter, aiSettingsFromToml } from "../../src/ai/router.js";
import { AiConfigError, AiHost, AiProviderError, AiRequest, AiResponse, ResolvedModel } from "../../src/ai/types.js";
import { parseToml } from "../../src/project.js";
import { HttpError } from "../http.js";
import type { SecretBox } from "../secretbox.js";

export const AI_PROVIDERS = ["ollama", "anthropic", "openai"] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];
const DEFAULT_URL: Record<AiProviderName, string> = { ollama: "http://127.0.0.1:11434", anthropic: "https://api.anthropic.com", openai: "https://api.openai.com" };

interface Saved { provider: AiProviderName; model: string; baseUrl: string; key: string | null; encrypted: boolean }
type Live = Omit<Saved, "encrypted">;
export interface AiStore { read(): Saved | null; write(v: Saved | null): void; box: SecretBox; fetchImpl?: typeof fetch }

const isLoopback = (h: string) => h === "localhost" || h === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(h);

export function cleanUrl(provider: AiProviderName, raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return DEFAULT_URL[provider];
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`); } catch { throw new HttpError(400, "that address isn't valid"); }
  if (u.username || u.password || u.search || u.hash) throw new HttpError(400, "use a plain address, like https://api.example.com");
  if (provider !== "ollama" && u.protocol !== "https:" && !isLoopback(u.hostname)) throw new HttpError(400, "the address must start with https:// so your key stays private");
  return (u.origin + u.pathname).replace(/\/+$/, "").replace(/\/v1$/, ""); // people paste ".../v1"; the adapter adds it
}

export class LocalAi {
  constructor(private store: AiStore) {}
  private get fetch() { return this.store.fetchImpl ?? fetch; }

  private live(): Live | null {
    const s = this.store.read();
    if (!s || !AI_PROVIDERS.includes(s.provider)) return null;
    try { return { provider: s.provider, model: s.model, baseUrl: s.baseUrl, key: s.key && s.encrypted ? this.store.box.open(s.key) : s.key }; } catch { return { ...s, key: null }; }
  }
  status() {
    const s = this.live();
    return s ? { connected: true, provider: s.provider, model: s.model, baseUrl: s.baseUrl, defaultUrl: s.baseUrl === DEFAULT_URL[s.provider], hasKey: !!s.key, encrypted: this.store.read()!.encrypted } : { connected: false };
  }

  /** Reads the form. A saved key is reused only for the same provider at the same address. */
  private parse(b: Record<string, unknown>, needModel = true): Live {
    const provider = b.provider as AiProviderName;
    if (!AI_PROVIDERS.includes(provider)) throw new HttpError(400, "choose where your AI runs");
    const baseUrl = cleanUrl(provider, b.baseUrl);
    const model = typeof b.model === "string" ? b.model.trim() : "";
    if (needModel && !/^[^\s]{1,200}$/.test(model)) throw new HttpError(400, "choose a model");
    let key = typeof b.key === "string" && b.key.trim() ? b.key.trim() : null;
    if (key && !/^[\x21-\x7e]{1,500}$/.test(key)) throw new HttpError(400, "that key has characters a key can't have");
    if (!key) { const old = this.live(); if (old && old.provider === provider && old.baseUrl === baseUrl) key = old.key; }
    if (provider === "ollama") key = null;
    else if (!key && !(provider === "openai" && isLoopback(new URL(baseUrl).hostname))) throw new HttpError(400, "paste your API key");
    return { provider, model, baseUrl, key };
  }

  save(b: Record<string, unknown>) {
    const s = this.parse(b), encrypted = !!s.key && this.store.box.available;
    this.store.write({ ...s, key: s.key && encrypted ? this.store.box.seal(s.key) : s.key, encrypted });
    return this.status();
  }
  disconnect() { this.store.write(null); return this.status(); }

  private router(s: Live) {
    const env: Record<string, string | undefined> = { ANTHROPIC_API_KEY: s.key ?? undefined, OPENAI_API_KEY: s.key ?? "none", OLLAMA_HOST: s.baseUrl, OPENAI_BASE_URL: s.baseUrl, ANTHROPIC_BASE_URL: s.baseUrl };
    // Redirects are refused: they could carry the key to another site.
    return new AiRouter({ settings: { models: {}, pricing: {} }, env: (n) => env[n], approve: async () => false, fetch: (url, init) => this.fetch(url, { ...init, redirect: "error" }) });
  }
  private async complete(s: Live, req: AiRequest, signal: AbortSignal): Promise<AiResponse> {
    try { return await this.router(s).complete({ provider: s.provider, model: s.model }, req, signal); }
    catch (e) { throw e instanceof AiProviderError ? new AiProviderError(explain(e.message, s), e.retryable, e.status) : e; }
  }

  /** What a run needs, or null when nothing is connected (runs then use sample answers). */
  forRun(files: Record<string, string>): { model: ResolvedModel; limits: AiHost["limits"]; broker: (req: AiRequest, signal: AbortSignal) => Promise<AiResponse> } | null {
    const s = this.live();
    if (!s) return null;
    let price: ResolvedModel["price"] = s.provider === "ollama" ? { input: 0, output: 0 } : undefined, limits: AiHost["limits"] = {};
    try {
      const t = aiSettingsFromToml(parseToml(files["oumua.toml"] ?? "") as Record<string, Record<string, unknown>>);
      price = t.pricing[`${s.provider}:${s.model}`] ?? price; limits = { maxCostUsd: t.maxCostUsd, maxTotalTokens: t.maxTotalTokens };
    } catch (e) { if (e instanceof AiConfigError) throw new HttpError(400, e.message); /* a broken oumua.toml is reported elsewhere */ }
    return { model: { provider: s.provider, model: s.model, price }, limits, broker: (req, signal) => this.complete(s, req, signal) };
  }
  async ask(req: AiRequest, ms: number): Promise<{ response: AiResponse; model: string }> {
    const s = this.live();
    if (!s) throw new HttpError(409, "connect an AI first");
    const signal = AbortSignal.timeout(ms);
    try { return { response: await this.complete(s, req, signal), model: `${s.provider}:${s.model}` }; }
    catch (e) { throw new HttpError(502, signal.aborted ? "the model took too long to answer" : (e as Error).message); }
  }

  async models(b: Record<string, unknown>): Promise<{ models: string[] }> {
    const s = this.parse(b, false);
    const headers: Record<string, string> = s.provider === "anthropic" ? { "x-api-key": s.key!, "anthropic-version": "2023-06-01" } : s.key ? { authorization: `Bearer ${s.key}` } : {};
    let res: Response;
    try { res = await this.fetch(s.baseUrl + (s.provider === "ollama" ? "/api/tags" : s.provider === "anthropic" ? "/v1/models?limit=100" : "/v1/models"), { headers, redirect: "error", signal: AbortSignal.timeout(10_000) }); }
    catch { throw new HttpError(502, explain("fetch failed", s)); }
    if (!res.ok) throw new HttpError(502, explain(`HTTP ${res.status}`, s));
    const j = await res.json().catch(() => ({})) as { models?: { name?: unknown }[]; data?: { id?: unknown }[] };
    const names = (s.provider === "ollama" ? (j.models ?? []).map((m) => m.name) : (j.data ?? []).map((m) => m.id)).filter((x): x is string => typeof x === "string" && x.length <= 200);
    return { models: names.slice(0, 500) };
  }

  /** One tiny typed question, the same kind an `ai task` asks. */
  async test(b: Record<string, unknown>): Promise<{ ok: true; ms: number }> {
    const s = this.parse(b), t0 = Date.now(), signal = AbortSignal.timeout(120_000);
    const req: AiRequest = { taskName: "studio.test", system: "Call the 'respond' tool with ok set to true.", messages: [{ role: "user", content: [{ type: "text", text: "Are you there?" }] }], toolChoice: { name: "respond" }, maxTokens: 500,
      tools: [{ name: "respond", description: "Your answer.", inputSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } }] };
    let r: AiResponse;
    try { r = await this.complete(s, req, signal); } catch (e) { throw new HttpError(502, signal.aborted ? "the model took too long to answer" : (e as Error).message); }
    if (!r.content.length) throw new HttpError(502, "the model answered with nothing. Try a different model.");
    return { ok: true, ms: Date.now() - t0 };
  }
}

/** Turns the usual connection failures into something a person can act on. */
function explain(m: string, s: Live): string {
  if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(m)) return s.provider === "ollama" ? "Can't reach Ollama. Open the Ollama app and try again." : `Can't reach ${new URL(s.baseUrl).host}. Check your internet connection.`;
  if (/HTTP 40[13]\b/.test(m)) return `${new URL(s.baseUrl).host} didn't accept that key.`;
  if (/HTTP 404\b/.test(m)) return s.provider === "ollama" ? `Ollama doesn't have '${s.model}'. In a terminal, run: ollama pull ${s.model}` : `${new URL(s.baseUrl).host} doesn't have the model '${s.model}'.`;
  if (/HTTP 429\b/.test(m)) return `${new URL(s.baseUrl).host} says you've reached your limit. Wait a bit, or check your plan. (${m.slice(0, 160)})`;
  return m;
}
