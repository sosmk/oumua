# Providers and configuration

## Providers

| Provider | Model string | Credentials |
|---|---|---|
| Anthropic | `anthropic:<model-id>` | `ANTHROPIC_API_KEY` |
| OpenAI (and compatible servers) | `openai:<model-id>` | `OPENAI_API_KEY`; `OPENAI_BASE_URL` for compatible servers |
| Ollama (local models) | `ollama:<model>` | none; `OLLAMA_HOST` if not `127.0.0.1:11434` |
| Mock (offline) | `mock:<name>` | none |

Keys are read from the environment at call time. They never appear in source, bytecode, logs, audit records or error messages, and OUMUA never asks you to paste them anywhere else. Use the model ids listed by your provider.

The **mock** provider needs no network. It returns the smallest valid value for the declared type, or scripted responses from fixtures, so programs and tests run anywhere.

## Choosing the model

From highest to lowest priority:

1. `--ai-model=provider:model` on the command line (applies to the `default` profile)
2. `model: "..."` in the declaration
3. `[ai] default` in `oumua.toml`
4. the `OUMUA_AI_MODEL` environment variable
5. otherwise calls fail with kind `config` (except under `oumua test`, which uses the mock)

## oumua.toml

```toml
[ai]
default = "fast"                    # profile used by declarations without `model`
maxCostUsd = 1.0                    # run-wide spending limit (needs pricing)
maxTotalTokens = 200000             # run-wide token limit
audit = true                        # write .oumua/ai-audit.jsonl

[ai.models]
fast = "openai:<model-id>"
careful = "anthropic:<model-id>"
local = "ollama:<model>"

[ai.pricing]                        # USD per million input/output tokens; copy current prices from your provider
"openai:<model-id>" = "0.15/0.60"
"anthropic:<model-id>" = "3.00/15.00"
```

A declaration then picks a profile with `model: "careful"`.

## Checking configuration

`oumua doctor` reports which provider keys are set (never their values) and which model each profile resolves to.

## On OUMUA Cloud

Set the app's AI model in its settings and add the provider key as an encrypted **secret** with the same variable name (for example `ANTHROPIC_API_KEY`). Without both, apps use the offline mock.

## In Studio

The Studio AI assistant is configured by the server operator (`OUMUA_ASSIST_MODEL` and a provider key on the server). Its usage counts against your plan's daily token allowance.
