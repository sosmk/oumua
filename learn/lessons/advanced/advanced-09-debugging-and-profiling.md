# Debugging and profiling
<!-- lesson: {"id": "advanced-09-debugging-and-profiling", "title": "Debugging and profiling", "level": "advanced", "order": 9, "minutes": 30, "tags": ["tools", "performance"], "related": ["advanced-08-persistent-data", "beginner-01-hello-world"], "docs": ["advanced/debugging", "advanced/profiling", "reference/errors"], "ai": false} -->

When a program misbehaves, the debugger shows you what it's really doing. When it's slow, the profiler shows where the time goes.

## Objectives

- Set breakpoints, step through code and inspect variables
- Read a stack trace from a panic
- Find hot spots with the profiler and fix one

## Prerequisites

- [Generics](#/advanced-01-generics)
- Comfortable with Studio or the CLI

## Steps

### 1. Breakpoints in Studio

Click the gutter next to a line, press **Debug** (F5). When it pauses, the **Run and debug** view shows variables and the call stack. Step over (F10), into (F11), out (Shift+F11), or continue (F5).

### 2. The terminal debugger

```text
oumua debug --break 12
(oumua-dbg) locals        # variables in the current function
(oumua-dbg) p total       # one variable
(oumua-dbg) bt            # call stack
(oumua-dbg) n             # next line
(oumua-dbg) c             # continue
```

### 3. Reading a panic

A panic prints the message and a stack trace with file and line for each frame — start at the top frame in your own code. Common causes: a bad list index, `unwrap()` on `None`, integer overflow.

### 4. Profiling

```sh
oumua profile           # or the Profile button in Studio
```

The report lists functions by the share of VM instructions they executed, call counts and time, then the hottest lines. Compare instruction counts before and after a change; they're stable between runs, unlike times.

## The complete program

```oumua
-- A slow version: recomputes the same values again and again.
var slowCalls = 0
function slowFib(n: Integer) -> Integer {
    slowCalls += 1
    if n < 2 { return n }
    return slowFib(n - 1) + slowFib(n - 2)
}

-- The profiler points at slowFib; remembering results fixes it.
var fastCalls = 0
let memo: Map<Integer, Integer> = {}
function fastFib(n: Integer) -> Integer {
    fastCalls += 1
    if n < 2 { return n }
    let known = memo.get(n)
    if known.isSome() { return known.unwrap() }
    let v = fastFib(n - 1) + fastFib(n - 2)
    memo.set(n, v)
    return v
}

print("slowFib(20) = ${slowFib(20)} after ${slowCalls} calls")
print("fastFib(20) = ${fastFib(20)} after ${fastCalls} calls")
print("fastFib(80) = ${fastFib(80)}")
```

## Expected output

```text
slowFib(20) = 6765 after 21891 calls
fastFib(20) = 6765 after 39 calls
fastFib(80) = 23416728348467685
```

## Common mistakes

- Optimising before measuring — profile first.
- Comparing timings from single runs; compare instruction counts or average several runs.
- Leaving `print` debugging in finished code; use the debugger or `log.debug` (shown only with `OUMUA_LOG=debug`).

## Exercises

1. Run `oumua profile` on the slow version only and note which line is hottest (answer in a comment), then print `done`.
2. The function below panics for an empty list. Fix it to return `None` instead.

## Solutions

### Exercise 1

```oumua
-- The hottest lines are the base case check and the recursive call inside slowFib.
print("done")
```

Output:

```text
done
```

### Exercise 2

```oumua
function firstWord(words: List<String>) -> String? {
    return words.first()
}
print(firstWord([]) ?? "none")
print(firstWord(["hi"]) ?? "none")
```

Output:

```text
none
hi
```

## Learn more

- [Debugging](/docs/#/advanced/debugging)
- [Profiling](/docs/#/advanced/profiling)
- [Error codes](/docs/#/reference/errors)

## Related tutorials

- [advanced-08-persistent-data](#/advanced-08-persistent-data)
- [beginner-01-hello-world](#/beginner-01-hello-world)
