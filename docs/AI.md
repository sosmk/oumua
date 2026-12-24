# Programming with AI in OUMUA

The normative rules are in `SPEC.md §13`. This guide is the practical version.

## 1. Try it offline (no key needed)

```sh
oumua run examples/ai_support_desk.oum --ai-model=mock:demo --ai-report
```

The mock provider returns the smallest valid answer for each declared type, so programs run end to
end without network access.

## 2. Use a real model

**Task: connect Anthropic** (same idea for OpenAI with `OPENAI_API_KEY`)

1. Sign in at https://console.anthropic.com, open **API keys**, create a key.
2. In your terminal: `export ANTHROPIC_API_KEY=<the key>` (or put it in a local `.env`, copied from `.env.example`; never commit it).
3. Pick the model id you want to use from the provider's model list.
4. Either pass it per run: `oumua run app.oum --ai-model=anthropic:<model-id>`
   or set it once in `oumua.toml`:
   ```toml
   [ai]
   default = "anthropic:<model-id>"
   ```
5. Run `oumua doctor` — it reports which keys are set (never their values).

**Task: use local models with Ollama**

1. Install Ollama from https://ollama.com and run `ollama pull <model>`.
2. Use `--ai-model=ollama:<model>` (set `OLLAMA_HOST` if it isn't on `127.0.0.1:11434`).

### Verify a provider (recommended once per provider)

```sh
export ANTHROPIC_API_KEY=...
oumua run examples/ai_support_desk.oum --ai-model=anthropic:<model-id> --ai-report
```
You should see a real ticket title instead of `mock`, and a usage line with non-zero tokens. Keep your key in the environment; never paste it into chats, issues or files you share.

## 3. Costs and limits

OUMUA counts tokens for every call. To get cost estimates and enforce money budgets, add the
current prices from your provider's pricing page:

```toml
[ai.pricing]
"anthropic:<model-id>" = "3.00/15.00"   # USD per million input / output tokens

[ai]
maxCostUsd = 2.0          # stop the run before it spends more
maxTotalTokens = 500000
```

Per declaration: `budgetUsd: 0.10`.

## 4. Agents, tools and safety

```oumua
--- Reads a customer's order history.
tool function orders(customer: String) -> List<String> { ... }

--- Issues a refund. Requires approval.
tool function refund(orderId: String, cents: Integer) -> Boolean { ... }

ai agent support(message: String) -> String {
    instructions: "Resolve the customer's issue."
    tools: [orders, refund]
    approve: [refund]       -- a human must say yes to each refund
    allow: ["net"]          -- tools may use the network, nothing else
    maxSteps: 6
}
```

* The doc comment is what the model reads, so describe what the tool does and when to use it.
* Tools get **no** file, network, process or environment access unless listed in `allow`.
* `approve` prompts in the terminal. In CI or other non-interactive runs, approval-gated calls are
  denied unless you pass `--ai-approve=all`.
* `--ai-audit` writes a JSON-lines record of every call, tool use and approval.

## 5. Testing AI code

`oumua test` never calls real providers (unless `--live-ai`). Script behaviour per declaration
in `tests/ai-fixtures.json`:

```json
{
  "support": [
    { "call": [{ "name": "orders", "input": { "customer": "acme" } }] },
    { "respond": "Your order shipped yesterday." }
  ]
}
```

## 6. Handling failures

```oumua
match await support(msg) {
    Ok(reply) => print(reply),
    Err(e) => match e.kind {
        "budget" => print("over budget"),
        "timeout" => print("try again later"),
        _ => print("AI failed: ${e.message}"),
    },
}
```
