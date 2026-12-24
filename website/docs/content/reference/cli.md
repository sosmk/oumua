# CLI reference

The `oumua` command. Run `oumua help` for this summary in your terminal.

```text
OUMUA 1.0.0 — one language, infinite possibilities.

Usage: oumua <command> [options]

Commands:
  new <name>             Create a new project in ./<name>
  run [file] [-- args]   Compile and run a file, a .oumb bytecode file, or the project entry  [--trace]
  build [file]           Compile to bytecode (build/<name>.oumb)  [-o out] [--emit ir|asm] [--release]
  debug [file]           Debug interactively  [--break N | file:N]... [--no-stop]
  profile [file]         Run with the profiler and print hot functions and lines  [--json]
  doctor                 Check the installation and environment

Packages:
  add <pkg>[@range]      Add a dependency (or: add <name> --path ../dir)
  remove <pkg>           Remove a dependency
  install [--frozen]     Install dependencies from oumua.toml / oumua.lock
  update [pkg...]        Update dependencies within their ranges
  list | info <pkg> | search <query> | audit
  login | logout | whoami   Registry credentials (API key from Studio → Account)
  publish [--dry-run]    Publish this package to the registry

Cloud (uses the same login):
  deploy [app] [--create]          Upload this project and release it (health-checked)
  apps [list|create|info|releases|stop|start|restart|delete] <app>
  logs <app> [--follow] [--lines N]
  env [list|set|unset] <app> [NAME=value...]
  secrets [list|set|unset] <app> [NAME]   (values are read from stdin)
  rollback <app> [version]
  cloud [status|run <app> <workflow> --input '{...}']
  check [file]           Type-check without running
  test [files...]        Run 'test' blocks (default: tests/**/*.oum)
  format [files...]      Format sources in place  [--check]
  version                Print the version

Run options:
  --deny-fs              Disallow file-system access from the program
  --deny-net             Disallow network access from the program
  --allow-process        Allow process.run (off by default; or [permissions] process = true)

AI options:
  --no-ai                Refuse all AI calls (they return Err with kind "disabled")
  --ai-model=P:MODEL     Use this model for the "default" profile (e.g. anthropic:<model-id>, mock:demo)
  --ai-approve=ask|all|none   How to handle tools that need approval (default: ask in a terminal)
  --ai-report            Print AI usage (calls, tokens, cost) when the program ends
  --ai-audit[=path]      Append an audit log (JSON lines; default .oumua/ai-audit.jsonl)
  --live-ai              Under 'oumua test', call real providers instead of the mock
```

## Common workflows

```sh
oumua new api && cd api            # new project
oumua run                          # run the entry file
oumua run tools/seed.oum -- --dry  # run another file with arguments
oumua check && oumua test          # CI checks
oumua build --release              # build/api.oumb without local-variable debug info
oumua format --check               # fail if files aren't formatted
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | compile errors, failing tests, or a command error |
| 2 | invalid usage |
| 101 | the program panicked |

## Configuration and credentials

| Variable | Purpose |
|---|---|
| `OUMUA_HOME` | where `oumua login` stores credentials (default `~/.oumua`) |
| `OUMUA_REGISTRY` | registry/Cloud server URL (default: the one you logged in to) |
| `OUMUA_TOKEN` | an API key to use instead of stored credentials (CI) |
| `OUMUA_AI_MODEL` | default AI model when `oumua.toml` doesn't set one |
| `OUMUA_LOG` | `debug`, `info`, `warn` or `error` for the `log` namespace |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OLLAMA_HOST` | AI providers |

In CI, provide `OUMUA_TOKEN` from your CI system's secret store; never print it.
