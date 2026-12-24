# Usage and audit

## Usage in your program

`ai.usage()` returns totals for every AI call made so far in this run:

```oumua
let u = ai.usage()
print("${u.calls} calls, ${u.inputTokens} input and ${u.outputTokens} output tokens")
print("estimated cost: ${u.costUsd ?? 0.0} USD, ${u.durationMs} ms")
```

`costUsd` is `None` when a model without pricing was used.

`oumua run --ai-report` prints the same totals, per declaration, when the program ends.

## Audit log

`--ai-audit` (or `[ai] audit = true`) appends a JSON-lines record of every model call, tool call, approval decision and result to `.oumua/ai-audit.jsonl` (or the path you give). Records include timestamps, the declaration, the model, token counts and outcomes. API keys never appear in it.

Keep audit logs out of version control; they can contain the data your program sent to models.

## On the platform

- The Studio AI assistant records per-user token usage, enforces the plan's daily allowance and shows usage in Studio.
- Administrators see aggregate assistant usage in the admin dashboard.
