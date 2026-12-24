# Profiling

The profiler counts VM instructions and measures time per function and per line.

```sh
oumua profile                 # entry file of the project
oumua profile tools/bench.oum --json
```

Example report:

```text
total: 83,626 instructions in 19.3 ms

functions (by self instructions):
     self      calls    incl ms  function
  100.0%       8361       18.0  fib (src/main.oum)
    0.0%          1       18.4  <init src/main.oum> (src/main.oum)

hot lines:
   50.0%  src/main.oum:2
   50.0%  src/main.oum:3
```

- **self** — share of instructions executed in the function itself.
- **calls** — number of calls.
- **incl ms** — wall time including callees.
- **hot lines** — lines with the most executed instructions.

In Studio, **Profile** shows the same data in the **Profiler** tab.

## Tips

- Instruction counts are stable between runs; times vary. Compare instruction counts when you optimize.
- Profile release builds' behaviour with representative input.
- Async waits (`sleep`, I/O, AI calls) don't count as instructions; check **incl ms** for them.
