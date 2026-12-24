# Testing AI code and setting limits
<!-- lesson: {"id": "advanced-05-ai-testing-and-limits", "title": "Testing AI code and setting limits", "level": "advanced", "order": 5, "minutes": 30, "tags": ["ai", "testing"], "related": ["advanced-04-ai-agents-and-tools", "advanced-06-http-and-apis"], "docs": ["ai/testing", "ai/limits", "ai/usage-audit"], "ai": true} -->

AI code must be testable without a network and safe against runaway costs. OUMUA gives you scripted fixtures, error simulation and enforced limits.

## Objectives

- Script model answers and failures with fixtures
- Handle each `AiError` kind deliberately
- Configure retries, timeouts and spending limits

## Prerequisites

- [AI agents and tools](#/advanced-04-ai-agents-and-tools)

## Steps

### 1. Fixtures

`oumua test` never calls a real model unless you pass `--live-ai`. Put scripted answers in `tests/ai-fixtures.json`, keyed by declaration name. Entries are used in order: `respond` gives an answer, `call` makes an agent call tools, `error` simulates a provider failure, and `text` returns unstructured text to exercise correction rounds.

### 2. Handle error kinds

```oumua
ai task headline(text: String) -> String {
    instructions: "Write a headline for: ${text}"
}
match await headline("Local team wins") {
    Ok(h) => print(h),
    Err(e) => match e.kind {
        "timeout" => print("try again later"),
        "budget" => print("over budget"),
        "provider" => print("provider problem: ${e.message}"),
        _ => print("failed: ${e.kind}"),
    },
}
```

### 3. Limits

Per declaration: `retries`, `timeoutMs`, `maxTokens`, `budgetUsd` (and `maxSteps` for agents). For the whole run, in `oumua.toml`:

```toml
[ai]
maxCostUsd = 1.0
maxTotalTokens = 200000

[ai.pricing]
"anthropic:<model-id>" = "3.00/15.00"   # copy current prices from your provider
```

Money limits need prices: with a real provider, a `budgetUsd` without pricing for the model fails with kind `config` — OUMUA won't guess prices. The offline mock provider costs nothing, so budgets never stop it. The program below simulates a provider outage with an `error` fixture.

### 4. A test

```oumua
class Label {
    let label: String
}
ai task classify(text: String) -> Label {
    instructions: "Classify: ${text}"
}
test "classify returns a label" {
    let r = await classify("great")
    assert(r.isOk(), "expected Ok")
}
```

## AI fixtures

The offline mock provider uses these scripted answers (save them as `tests/ai-fixtures.json` to use them in tests):

```json
{
  "summarize": [
    {
      "respond": "OUMUA makes AI results typed."
    },
    {
      "error": "service unavailable",
      "retryable": false
    }
  ],
  "expensive": [
    {
      "respond": "Space is big, dark and mostly empty."
    }
  ]
}
```

## The complete program

```oumua
ai task summarize(text: String) -> String {
    instructions: "Summarise in one sentence: ${text}"
    retries: 0
    timeoutMs: 5000
}

ai task expensive(text: String) -> String {
    instructions: "Write a long essay about: ${text}"
    budgetUsd: 0.01
}

function report(label: String, r: Result<String, AiError>) {
    match r {
        Ok(s) => print("${label}: ${s}"),
        Err(e) => print("${label}: ${e.kind} error"),
    }
}

report("first call", await summarize("OUMUA has typed AI."))
report("second call", await summarize("Providers sometimes fail."))
report("budgeted call", await expensive("space"))
let u = ai.usage()
print("Model calls: ${u.calls}, estimated cost: ${u.costUsd ?? 0.0} USD")
```

## Expected output

With the offline mock provider and the fixtures above:

```text
first call: OUMUA makes AI results typed.
second call: provider error
budgeted call: Space is big, dark and mostly empty.
Model calls: 3, estimated cost: 0.0 USD
```

## Common mistakes

- Running tests against real providers in CI and paying for it — keep `--live-ai` for manual checks.
- Catching every error the same way; a timeout and a budget stop need different responses.
- Setting `budgetUsd` without adding pricing, then being surprised by a `config` error.

## Exercises

1. Add a fixture entry `{"text": "not json"}` before a valid answer and explain (in a comment) why the task still succeeds with `retries: 1`.
2. Write a function that turns an `AiError` kind into a user-friendly message for `timeout`, `budget`, `denied` and anything else.

## Solutions

### Exercise 1

```oumua
-- With retries: 1, the runtime sends the validation error back to the model and asks again;
-- the second fixture entry is valid, so the call succeeds.
print("explained")
```

Output:

```text
explained
```

### Exercise 2

```oumua
function friendly(kind: String) -> String {
    return match kind {
        "timeout" => "The AI service is slow right now. Please try again.",
        "budget" => "This feature has reached its spending limit.",
        "denied" => "That action needs approval.",
        _ => "Something went wrong with the AI service.",
    }
}
print(friendly("budget"))
print(friendly("provider"))
```

Output:

```text
This feature has reached its spending limit.
Something went wrong with the AI service.
```

## Learn more

- [Testing AI code](/docs/#/ai/testing)
- [Retries, timeouts, spending limits](/docs/#/ai/limits)
- [Usage and audit](/docs/#/ai/usage-audit)

## Related tutorials

- [advanced-04-ai-agents-and-tools](#/advanced-04-ai-agents-and-tools)
- [advanced-06-http-and-apis](#/advanced-06-http-and-apis)
