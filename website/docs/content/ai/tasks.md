# AI tasks

An `ai task` is a single typed request to a model.

```oumua
class Invoice {
    let vendor: String
    let totalCents: Integer
    let dueDate: String?
}

ai task extractInvoice(text: String) -> Invoice {
    instructions: "Extract the vendor, total in cents and due date (ISO 8601) from this invoice text: ${text}"
    model: "default"
    temperature: 0.0
    maxTokens: 800
    retries: 2
    timeoutMs: 30000
}

let r = await extractInvoice("ACME Corp — total $1,250.00 — due 2027-01-15")
match r {
    Ok(inv) => print("${inv.vendor}: ${inv.totalCents} cents, due ${inv.dueDate ?? "n/a"}"),
    Err(e) => print("couldn't extract (${e.kind}): ${e.message}"),
}
```

## Fields

| Field | Meaning | Default |
|---|---|---|
| `instructions` | The system prompt. Any `String` expression; parameters are in scope. | required |
| `model` | A profile name from `oumua.toml` or `"provider:model"` | `"default"` |
| `temperature` | 0 to 2 | provider default |
| `maxTokens` | Output tokens per model call | 4096 |
| `retries` | Transport retries and output-correction rounds | 2 |
| `timeoutMs` | Per model call | 60000 |
| `budgetUsd` | Spending limit for this declaration (needs pricing) | none |

Fields other than `instructions` must be literals (`E0349`). Duplicate or unknown fields are errors (`E0347`, `E0348`).

## Types

- The parameters and the output type must be serialisable: primitives, `List`, `Set`, `Map`, optionals, results and classes made of those (`E0341`).
- A non-class output such as `List<String>` or `Integer` is fine; the runtime wraps it for the model.
- AI declarations can't be generic (`E0344`).

## Running tasks concurrently

Tasks start when called, so several can run at once:

```oumua
ai task translate(text: String, language: String) -> String {
    instructions: "Translate into ${language}: ${text}"
}

let fr = translate("Good morning", "French")
let es = translate("Good morning", "Spanish")
print((await fr).unwrapOr("?"))
print((await es).unwrapOr("?"))
```
