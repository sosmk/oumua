# Debugging

OUMUA's debugger works on the real bytecode with source-level breakpoints, stepping, the call stack and variables.

## In Studio

1. Click the gutter next to a line to set a breakpoint (click again to remove it).
2. Press **Debug** (F5).
3. When execution pauses, the **Run and debug** view shows variables and the call stack.
4. Continue (F5), step over (F10), step into (F11), step out (Shift+F11) or stop.

## In a terminal

```sh
oumua debug                       # pauses on the first line
oumua debug --break 12            # break at line 12 of the entry file
oumua debug --break src/util.oum:8 --no-stop
```

Commands at the `(oumua-dbg)` prompt:

| Command | Action |
|---|---|
| `c` | continue to the next breakpoint |
| `s` | step into the next line |
| `n` | step over calls |
| `o` | run until the current function returns |
| `b [file:]N`, `d [file:]N`, `bl` | set, delete, list breakpoints |
| `p NAME`, `locals`, `globals` | inspect variables |
| `bt`, `f N` | call stack, select a frame |
| `l` | show source around the current line |
| `trace on` | print every executed line |
| `q` | quit |

A breakpoint on a line without code moves to the next line that has code.

## Other tools

- `oumua run --trace` prints each executed line.
- `log.debug(...)` writes to standard error when `OUMUA_LOG=debug`.
- Panics print a stack trace with file and line for every frame.
