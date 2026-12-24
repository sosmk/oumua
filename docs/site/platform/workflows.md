# Workflows and scheduling

Any function in the entry file declared `function name(input: String) -> String` is an **action**:

```oumua
function summarize(input: String) -> String {
    return "{\"length\": ${input.length()}}"
}
```

Run one directly: `POST /api/cloud/apps/<name>/actions/summarize {"input": "..."}`.

A **workflow** chains actions:

```json
{
  "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] },
  "steps": [
    { "id": "measure", "action": "summarize", "input": "{{input.text}}" },
    { "id": "alert", "action": "notify", "input": "{{steps.measure.output}}", "if": "steps.measure.output.length > 100", "retries": 2, "backoffMs": 1000, "onError": "continue" }
  ],
  "output": "{{steps.measure.output}}"
}
```

- Inputs are validated against `inputSchema`; step outputs that are JSON can be used in later templates and conditions.
- `if` supports `==`, `!=`, `>`, `<`, `>=`, `<=`, `exists`, `missing`.
- `retries` (0–5) with exponential backoff; `onError` is `fail` (default) or `continue`.
- Add a 5-field cron `schedule` (UTC) to run it automatically, e.g. `0 6 * * 1`.
- Every run is recorded with per-step status, attempts, timing and errors; failures can email you.

```sh
oumua cloud run my-api nightly --input '{"text": "hello"}'
```

AI agents inside actions follow the language's explicit permissions: only tools listed in the agent can be called, `allow` scopes capabilities, and real models are used only when you configure one for the app.

## Scheduling

Give a workflow a `schedule` with a five-field cron expression, evaluated in UTC:

| Expression | Runs |
|---|---|
| `*/15 * * * *` | every 15 minutes |
| `0 6 * * *` | daily at 06:00 UTC |
| `0 6 * * 1` | Mondays at 06:00 UTC |
| `0 0 1 * *` | the first of each month |

Scheduled runs appear in the workflow's history with trigger `schedule`. A failing scheduled run can email the app owner.
