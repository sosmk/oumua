# Error codes

OUMUA reports problems in four places. Each has stable identifiers you can search for.

## 1. Compiler diagnostics (`E0xxx`, `W0xxx`)

Shown by `oumua check`, `oumua run`, Studio and the Playground. The full list with explanations is in [Diagnostic codes](#/reference/diagnostics). The most common:

| Code | Meaning | Typical fix |
|---|---|---|
| E0402 | assignment to an immutable binding | declare it with `var` |
| E0301 | type mismatch | convert (`.toString()`, `.toFloat()`) or fix the value |
| E0331 / E0334 | operator not defined for these types / `??` needs an optional | check the operand types |
| E0401 | undefined name | check spelling and imports |
| E0501 | missing return on some path | return a value on every path |
| E0510 | `await` outside an async function | mark the function `async` |
| E0601 | non-exhaustive `match` | add the missing arms or `_` |
| E0703 | field not initialized | set it in `init` or give it a default |
| E0704 | class doesn't implement an interface method | add the method with the exact signature |
| E0341 | type not serialisable for AI or JSON | use primitives, collections, optionals, results and data classes |
| E0347 / E0348 / E0349 | duplicate, unknown or invalid AI field | see [AI tasks](#/ai/tasks) |

## 2. Runtime panics

A panic stops the program (exit status 101) with a message and stack trace:

| Message | Cause |
|---|---|
| `integer overflow` | arithmetic beyond the 64-bit range |
| `integer division by zero`, `integer modulo by zero` | integer `/` or `%` by zero |
| `list index N out of bounds (length L)` | `list[i]` with a bad index (use `list.get(i)`) |
| `key K not found in map` | `map[key]` with a missing key (use `map.get(key)`) |
| `called unwrap() on None`, `called unwrap() on Err(…)` | `unwrap()` on an empty optional or an error |
| `cannot convert X to Integer` | `toInteger()` on NaN, infinity or an out-of-range float |
| `stack overflow (recursion too deep)` | recursion beyond the frame limit |
| `instruction budget exhausted` | a hosted run hit its execution limit |
| `deadlock: …` | the main task waits on a task that can never complete |
| `permission denied: …` | a capability check in a function that doesn't return `Result` (for example `fs.exists`) |
| `assertion failed: …` | `assert` / `assertEqual` in a test |
| your message | `panic("...")` |

## 3. AI errors (`AiError.kind`)

| Kind | Meaning |
|---|---|
| `config` | no model configured, missing key, or a budget without pricing |
| `provider` | the provider refused or failed (after retries) |
| `timeout` | a model call took longer than `timeoutMs` |
| `invalid_output` | the answer didn't match the output type after `retries` corrections |
| `budget` | a spending or token limit would be exceeded |
| `denied` | an approval-gated tool was denied |
| `disabled` | AI is off (`--no-ai`) |
| `max_steps` | the agent used `maxSteps` model calls |
| `tool` | a tool failed |

## 4. HTTP API errors

The platform API returns JSON `{"error": "message"}` with a status code:

| Status | Meaning |
|---|---|
| 400 | invalid input; the message says which field |
| 401 | not signed in, or invalid API key |
| 402 | payment required (paid package not purchased) |
| 403 | not allowed (role, verification, CSRF header, suspended account) |
| 404 | not found or not visible to you |
| 409 | conflict (already exists, already in progress) |
| 413 | too large |
| 429 | rate limited; see `retry-after` |
| 502 / 503 | an upstream provider failed, or the feature isn't configured |
