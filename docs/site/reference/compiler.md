# Compiler and runtime

OUMUA source is compiled ahead of time to OUMUA bytecode and executed by the OUMUA virtual machine. Nothing is translated to JavaScript or Python; the toolchain happens to be implemented in TypeScript.

## Pipeline

1. **Lexer** — tokens, string templates, contextual keywords (`ai`, `task`, `agent`, `tool`, `test`, `from`).
2. **Parser** — an AST with source spans and error recovery.
3. **Checker** — name resolution, type inference, generics with interface bounds, exhaustiveness of `match`, return paths, mutability, AI declaration checks. Over 100 stable diagnostic codes ([reference](#/reference/diagnostics)).
4. **IR** — a typed, label-based stack IR with a peephole pass (`oumua build --emit ir`).
5. **Bytecode** — `.oumb` files (format v2; v1 files still load), with a structural verifier and a disassembler (`oumua build --emit asm`).
6. **VM** — a stack machine with cooperative fibers for `async`/`await`, checked 64-bit integers, instruction budgets, frame limits and instrumentation hooks used by the debugger and profiler.

## CLI

```sh
oumua run [file]             # compile and run (project entry by default)
oumua build [--release]      # write build/<name>.oumb (release strips local-variable debug info)
oumua check                  # type-check only
oumua test                   # run test blocks
oumua debug [file]           # terminal debugger: break, step, locals, stack
oumua profile [file]         # instruction counts and time per function and line
oumua format [--check]
oumua doctor                 # environment and provider configuration (never prints secret values)
```

## Permissions

Programs run by the CLI have file access unless you pass `--deny-fs`; process execution is off unless enabled with `--allow-process` or `[permissions] process = true`. AI calls reach a real provider only when one is configured. Programs on the platform (Playground, Studio runs, Cloud) run in separate sandboxed processes with no file-system writes and no access to server secrets.

See the [specification](#/reference/spec) for the full language definition and the [standard library](#/reference/stdlib).
