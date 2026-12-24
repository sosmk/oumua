# Troubleshooting

## `oumua: command not found`

Run `npm link` in the OUMUA folder, or call it as `node dist/src/cli.js`. Check that `node --version` prints v22.5 or newer.

## "error[E0xxx]" when compiling

Look the code up in [Error codes](#/reference/errors). The message names the file, line and column. `oumua check` prints all diagnostics without running anything.

## The program panics

A panic means a bug: integer overflow, an out-of-bounds index, `unwrap()` on `None`, or an explicit `panic(...)`. The stack trace shows where it happened. Use `oumua debug` or Studio's debugger to inspect variables before the failing line.

## "permission denied" from `fs`, `http` or `process`

Programs need permission for files, network and processes. Enable what you need in `oumua.toml` `[permissions]`, or remove `--deny-fs` / `--deny-net`. Inside AI tools, add the capability to the agent's `allow` list.

## AI calls return `Err` with kind `config`

No model is configured or a provider key is missing. Run `oumua doctor`; set `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` in your environment and a model in `oumua.toml` `[ai]`, or use `--ai-model=mock:demo` to run offline. A `budgetUsd` limit needs prices in `[ai.pricing]`.

## Studio Desktop won't open on macOS

If the downloads page marks the build as unsigned, Gatekeeper blocks it. Right-click the app → **Open** → **Open**. Only do this for files whose checksum matches the downloads page.

## Studio Desktop says it can't reach my account

Everything local keeps working offline. Cloud, Marketplace installs, the AI assistant and sync need the server address and an API key (**Account → Connect**). Check the address starts with `https://`.

## `oumua install --frozen` fails

`oumua.lock` doesn't match `oumua.toml`. Run `oumua install` locally, commit the updated lockfile, and use `--frozen` in CI.

## Deployment marked failed

Open the build log (dashboard, Studio's Cloud panel, or `oumua apps releases <app>`). The log says which step failed: package install, compilation, startup, or the health check. The previous release keeps serving traffic.

Still stuck? See [Community](#/community) for where to ask.
