# Providers and configuration

## Providers

| Provider | Model string | Credentials |
|---|---|---|
| Anthropic | `anthropic:<model-id>` | `ANTHROPIC_API_KEY` |
| OpenAI (and compatible servers) | `openai:<model-id>` | `OPENAI_API_KEY`; `OPENAI_BASE_URL` for compatible servers |
| Ollama (local models) | `ollama:<model>` | none; `OLLAMA_HOST` if not `127.0.0.1:11434` |
| Mock (offline) | `mock:<name>` | none |

The command line reads keys from the environment at call time, and Studio Desktop asks for one in **Connect AI**. Keys never appear in source, bytecode, logs, audit records or error messages. Don't paste one anywhere else. Use the model ids listed by your provider.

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

**Studio Desktop** uses the AI you connect to it. Click **Connect AI** in the top bar and choose where it runs:

- **Ollama:** free, on your own computer, with no account. Install [Ollama](https://ollama.com/download), then run `ollama pull llama3.2` in a terminal. Check that your computer meets Ollama's requirements first.
- **Claude:** your own Anthropic API key. Anthropic charges you for what you use.
- **OpenAI or compatible:** your own key, plus the service's address if it isn't OpenAI.

The model you pick is used by the AI assistant and by every program you run, whatever `model` or `oumua.toml` says. Your `[ai]` limits and prices still apply. Tests keep using the mock, so they stay free and give the same result each time.

When an agent wants a tool from its `approve` list, the program pauses and Studio asks you to allow or deny it. Until you connect an AI, programs run with made-up sample answers, and the output says so.

Your key is encrypted with your system's keychain when there is one. Studio itself makes the calls, so the programs you run never see the key. One run can make up to 200 calls.

**Web Studio** uses the assistant model set by the server operator (`OUMUA_ASSIST_MODEL` and a provider key on the server). Its usage counts against your plan's daily token allowance.
