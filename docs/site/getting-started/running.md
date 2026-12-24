# Running programs

## The entry file

`oumua run` (or **Run** in Studio) compiles the whole project and runs the `entry` file from `oumua.toml`. Top-level statements in the entry file run in order; declarations (functions, classes, …) can appear anywhere in a file.

```oumua
print("starting")

function square(x: Integer) -> Integer { return x * x }

let total = [1, 2, 3].map(fn(x) => square(x)).reduce(0, fn(acc, x) => acc + x)
print("total: ${total}")
```

Output:

```text
starting
total: 14
```

## Run a single file

```sh
oumua run scripts/report.oum
oumua run scripts/report.oum -- --verbose input.csv    # arguments after -- reach env.args()
```

## Exit status

A program that finishes normally exits with status 0. A panic (for example, integer overflow or `panic("...")`) prints a stack trace and exits with status 101. Compilation errors exit with status 1 without running anything.

## Input and arguments

```oumua
let args = env.args()
print("got ${args.length()} argument(s)")
let name = env.get("USER") ?? "friend"
print("hi ${name}")
```

`input("prompt")` reads a line from standard input and returns `String?` (`None` at end of input).

## Permissions

Programs started by the CLI can read and write files unless you pass `--deny-fs`, and can't start other processes unless you pass `--allow-process` or set `[permissions] process = true`. Network access can be denied with `--deny-net`. In Studio, the Playground and Cloud, programs always run in sandboxed processes with time and memory limits.

## Build bytecode

```sh
oumua build                 # build/<name>.oumb
oumua run build/hello-app.oumb
oumua build --emit asm      # human-readable bytecode
```
