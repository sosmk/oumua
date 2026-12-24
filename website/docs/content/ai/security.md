# AI security

AI features follow the same rule as the rest of OUMUA: nothing happens implicitly.

## Model output is untrusted input

Treat everything a model returns like user input:

- The runtime validates the **shape** (types). You validate the **meaning** (ranges, business rules).
- Don't build file paths, shell commands, SQL or HTML from model output without validation.
- A model can be manipulated by text it reads (prompt injection). Design tools so that even a manipulated model can't do damage: least privilege, approvals, limits.

## Built-in safeguards

| Safeguard | How |
|---|---|
| Tool allow-list | Agents call only tools in `tools` |
| Capability scoping | Tools run with only the agent's `allow` capabilities |
| Argument validation | Tool arguments are type-checked before any code runs |
| Human approval | `approve: [...]` per sensitive tool |
| Limits | `maxSteps`, `timeoutMs`, `budgetUsd`, `maxCostUsd`, `maxTotalTokens` |
| Secrets | Provider keys come from the environment and are excluded from logs, audit records and errors |
| Offline mode | `--no-ai`, the mock provider, and `oumua test` without `--live-ai` |

## Data handling

Data you pass to a model is sent to that provider under its terms. Use a local model through Ollama when data mustn't leave your machine. Don't send secrets or personal data you aren't allowed to share.

## On hosted servers

Programs run in sandboxed processes. Approval-gated tools are denied in hosted runs. Cloud apps use a real model only when the app owner configures one and stores the key as an encrypted secret.
