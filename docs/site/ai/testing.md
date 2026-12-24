# Testing AI code

`oumua test` never calls a real model unless you pass `--live-ai`. AI declarations answer from the **mock** provider: the smallest valid value of the output type, or scripted responses.

## Scripted fixtures

Put responses per declaration in `tests/ai-fixtures.json`:

```json
{
  "classify": [
    { "respond": { "label": "positive", "confidence": 0.9 } }
  ],
  "helpdesk": [
    { "call": [{ "name": "orderStatus", "input": { "orderNumber": "1042" } }] },
    { "respond": { "text": "Your order shipped.", "sources": [] } }
  ]
}
```

- `respond` is the model's final answer (validated against the output type like a real one).
- `call` makes the model call tools, so you can test that tools run with the expected arguments.
- `error` simulates a provider failure: `{ "error": "rate limited", "retryable": true }`.
- `text` makes the model answer with plain text instead of structured output, to test correction rounds.
- Entries are used in order, one per model call.

```oumua
class Label {
    let label: String
    let confidence: Float
}

ai task classify(text: String) -> Label {
    instructions: "Classify: ${text}"
}

test "classify returns a typed label" {
    let r = await classify("great product")
    assert(r.isOk(), "expected a label")
    let l = r.unwrap()
    assert(l.confidence >= 0.0, "confidence must be non-negative")
}
```

## Testing failures

Use `error` and `text` fixture entries to check how your code handles provider failures and malformed answers. `--no-ai` makes every call return kind `disabled`.

## Live checks

`oumua test --live-ai` runs the same tests against your configured provider. Use it sparingly — it costs money and results vary — and never in public CI with real keys exposed.
