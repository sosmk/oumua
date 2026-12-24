# Retries, timeouts and spending limits

## Retries

`retries: N` (default 2) covers two things:

- **Transport retries** for retryable provider failures (network errors, HTTP 408/409/429/5xx, timeouts), with exponential backoff.
- **Correction rounds** when the response doesn't match the output type.

Non-retryable failures (such as an invalid key) fail immediately with kind `provider` or `config`.

## Timeouts

`timeoutMs` (default 60000) limits each model call. A call that takes longer fails with kind `timeout` after retries are used up.

## Step limits

Agents stop after `maxSteps` model calls (default 8) with kind `max_steps`.

## Spending limits

To enforce money limits, give OUMUA your provider's current prices in `oumua.toml`:

```toml
[ai.pricing]
"anthropic:<model-id>" = "3.00/15.00"     # USD per million input / output tokens

[ai]
maxCostUsd = 2.0          # whole run
maxTotalTokens = 500000   # whole run
```

and per declaration:

```oumua
ai task headline(article: String) -> String {
    instructions: "Write a headline for: ${article}"
    budgetUsd: 0.01
    retries: 1
    timeoutMs: 15000
}
```

Limits are checked **before** each model call, so an answer already received is never thrown away. When a limit would be exceeded, the call fails with kind `budget`. A `budgetUsd` without pricing for the model is a `config` error — OUMUA won't guess prices.

## Handling limit errors

```oumua
ai task summary(text: String) -> String {
    instructions: "Summarise: ${text}"
    budgetUsd: 0.02
}

match await summary("A long report...") {
    Ok(s) => print(s),
    Err(e) => match e.kind {
        "budget" => print("Skipped: over budget"),
        "timeout" => print("The model took too long; try again later"),
        _ => print("AI failed: ${e.message}"),
    },
}
```
