# AI tasks with typed results
<!-- lesson: {"id": "advanced-03-ai-tasks", "title": "AI tasks with typed results", "level": "advanced", "order": 3, "minutes": 30, "tags": ["ai"], "related": ["advanced-02-async-tasks", "advanced-04-ai-agents-and-tools"], "docs": ["ai/overview", "ai/tasks", "ai/structured-outputs", "ai/providers"], "ai": true} -->

An `ai task` asks a model for an answer of a specific type. The runtime validates the answer, retries when it doesn't fit, and gives you a `Result` you must handle.

## Objectives

- Declare an `ai task` with instructions and an output class
- Handle `Ok` and `Err` results and error kinds
- Run AI code offline with the mock provider

## Prerequisites

- [Async and tasks](#/advanced-02-async-tasks)
- [Working with JSON data](#/intermediate-08-json)

## Steps

### 1. Declare the output type

The output must be serialisable: primitives, collections, optionals and classes made of them.

```oumua
class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}
```

### 2. Declare the task

```oumua
class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}
ai task triage(message: String) -> Triage {
    instructions: "Classify this support message as billing, technical or other, decide if it is urgent, and summarise it in one sentence: ${message}"
    temperature: 0.0
    retries: 2
}
```

### 3. Call it and handle the result

Calling the task starts it; `await` gives a `Result<Triage, AiError>`. Without a configured model the Playground and `oumua test` use the offline mock provider, which returns the smallest valid value — or the scripted answers in `tests/ai-fixtures.json`, like the ones below.

### 4. Use a real model

Set a provider key in your environment (for example `ANTHROPIC_API_KEY`), and a model in `oumua.toml` under `[ai] default = "anthropic:<model-id>"`, or run with `--ai-model=...`. The program doesn't change.

## AI fixtures

The offline mock provider uses these scripted answers (save them as `tests/ai-fixtures.json` to use them in tests):

```json
{
  "triage": [
    {
      "respond": {
        "category": "billing",
        "urgent": true,
        "summary": "Customer was charged twice and wants a refund."
      }
    },
    {
      "respond": {
        "category": "other",
        "urgent": false,
        "summary": "Customer asks how to change their profile picture."
      }
    }
  ]
}
```

## The complete program

```oumua
class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}

ai task triage(message: String) -> Triage {
    instructions: "Classify this support message as billing, technical or other, decide if it is urgent, and summarise it in one sentence: ${message}"
    temperature: 0.0
    retries: 2
}

let messages = ["I was charged twice this month!", "How do I change my avatar?"]
for m in messages {
    match await triage(m) {
        Ok(t) => print("[${t.category}${match t.urgent { true => ", URGENT", false => "" }}] ${t.summary}"),
        Err(e) => print("could not triage (${e.kind}): ${e.message}"),
    }
}
print("AI calls made: ${ai.usage().calls}")
```

## Expected output

With the offline mock provider and the fixtures above:

```text
[billing, URGENT] Customer was charged twice and wants a refund.
[other] Customer asks how to change their profile picture.
AI calls made: 2
```

## Common mistakes

- Forgetting to handle `Err` — AI calls can always fail (network, limits, invalid output).
- Putting secrets or personal data in instructions without checking you're allowed to send them to the provider.
- Trusting the meaning of a typed answer: the type guarantees shape, not truth.

## Exercises

1. Add a field `confidence: Float` to `Triage` and print it (update the fixtures to include it).
2. Write an `ai task` that returns `List<String>` of three tags for a message, and print them joined with commas.

## Solutions

### Exercise 1

```oumua
class Triage {
    let category: String
    let confidence: Float
}
ai task triage(message: String) -> Triage {
    instructions: "Classify: ${message}"
}
match await triage("Refund please") {
    Ok(t) => print("${t.category} ${t.confidence}"),
    Err(e) => print(e.kind),
}
```

### Exercise 2

```oumua
ai task tags(message: String) -> List<String> {
    instructions: "Give three short tags for: ${message}"
}
match await tags("My parcel arrived damaged") {
    Ok(ts) => print(ts.join(", ")),
    Err(e) => print("failed: ${e.kind}"),
}
```

## Learn more

- [AI architecture](/docs/#/ai/overview)
- [AI tasks](/docs/#/ai/tasks)
- [Structured outputs](/docs/#/ai/structured-outputs)
- [Providers](/docs/#/ai/providers)

## Related tutorials

- [advanced-02-async-tasks](#/advanced-02-async-tasks)
- [advanced-04-ai-agents-and-tools](#/advanced-04-ai-agents-and-tools)
