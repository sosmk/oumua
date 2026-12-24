# AI in OUMUA: architecture

AI in OUMUA is explicit and typed. Only three kinds of declarations involve a model:

| Declaration | What it is |
|---|---|
| `ai task f(params) -> T { ... }` | One model call (plus correction rounds) that must produce a `T` |
| `ai agent f(params) -> T { ... }` | A loop where the model may call tools before producing a `T` |
| `tool function f(params) -> R { ... }` | An ordinary OUMUA function that agents may be allowed to call |

Calling an AI declaration returns `Task<Result<T, AiError>>`. You `await` it and handle both outcomes:

```oumua
class Sentiment {
    let label: String
    let confidence: Float
}

ai task sentiment(text: String) -> Sentiment {
    instructions: "Classify the sentiment of: ${text}"
}

match await sentiment("I love this keyboard") {
    Ok(s) => print("${s.label} (${s.confidence})"),
    Err(e) => print("AI error ${e.kind}: ${e.message}"),
}
```

## How a call flows

```text
your code ──► AI runtime ──► limits check ──► provider adapter ──► model
                 ▲                                                  │
                 │   validate against T ◄── structured response ◄───┘
                 │        │ mismatch: send the error back (up to `retries`)
                 │        ▼
                 └── Ok(T) / Err(AiError)       + usage ledger + audit log
```

1. The runtime sends `instructions` as the system prompt and the arguments as JSON.
2. It asks for structured output using a JSON Schema derived from `T`.
3. The response is validated with the same decoder as `json.decode`. Mismatches are sent back to the model with the exact failing path, up to `retries` times.
4. For agents, tool calls are validated against the tool's parameter types before any code runs, approval is requested where required, and the tool runs with only the capabilities in `allow`.
5. Limits (per-declaration `budgetUsd`, run-wide `maxCostUsd` and `maxTotalTokens`) are checked before each model call.
6. Every call is recorded in the usage ledger (`ai.usage()`) and, when enabled, the audit log.

## Error kinds

`AiError.kind` is one of `config`, `provider`, `timeout`, `invalid_output`, `budget`, `denied`, `disabled`, `max_steps`, `tool`.

## Pages in this section

[Tasks](#/ai/tasks) · [Agents](#/ai/agents) · [Tools](#/ai/tools) · [Permissions and approval](#/ai/permissions) · [Structured outputs](#/ai/structured-outputs) · [Providers and configuration](#/ai/providers) · [Retries, timeouts and spending limits](#/ai/limits) · [Usage and audit](#/ai/usage-audit) · [Security](#/ai/security) · [Testing AI code](#/ai/testing)
