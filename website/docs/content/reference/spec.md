# OUMUA Language Specification — v0.2

Status: **Draft, normative for the v0.2 reference implementation.**
Every feature described here is implemented and covered by tests unless it is explicitly
marked *(planned)*. Planned features are rejected by the compiler with a clear diagnostic.

---

## 1. Design principles

1. **Predictable by default.** Ordinary code is deterministic and statically typed. AI
   is never required to run a program, and AI operations are syntactically distinct.
2. **No implicit conversions.** `Integer` and `Float` never mix silently; strings never
   absorb numbers. Conversions are explicit method calls.
3. **Errors are values.** Recoverable failure uses `Result<T, E>` and `Optional<T>`.
   Unrecoverable failure is a *panic*, which aborts with a stack trace.
4. **One obvious way.** Small surface: `let`/`var`, `function`, `class`, `interface`,
   `match`, `for … in`.
5. **Portable execution.** Source compiles to a documented bytecode format (`.oumb`)
   executed by the OUMUA VM; the VM is the semantic reference, not the host language.

## 2. Source text

* Files are UTF‑8, extension `.oum`.
* Statements are terminated by a newline or `;`.
* A binary operator must appear on the same line as its left operand. A line that begins
  with `.` continues the previous expression (method chaining).

### 2.1 Comments

OUMUA uses double‑dash comments.

```
-- line comment
--- documentation comment: attached to the following declaration; for `tool function`s it
--- becomes the tool description the AI model sees
--[ block comment,
    may span lines ]--
```

### 2.2 Identifiers and keywords

`identifier = (letter | "_") { letter | digit | "_" }`

Keywords:

```
let var function return if else while for in break continue true false
class interface implements init self import export as match async await
extend namespace native fn
```

Contextual keywords (ordinary identifiers everywhere else): `from` (in imports), `test`
(before a string at top level), `ai` + `task`/`agent` (at top level), `tool` (before `function`).

### 2.3 Literals

| Kind     | Examples                                   | Type      |
|----------|--------------------------------------------|-----------|
| Integer  | `42`, `1_000_000`, `0xFF`, `0b1010`        | `Integer` |
| Float    | `3.14`, `1.0e-9`, `2e10`                   | `Float`   |
| String   | `"hi\n"`, `"Hello, ${name}!"`              | `String`  |
| Boolean  | `true`, `false`                            | `Boolean` |
| List     | `[1, 2, 3]`                                | `List<T>` |
| Map      | `{"a": 1, "b": 2}`                         | `Map<K,V>`|
| Set      | `#{1, 2, 3}`                               | `Set<T>`  |

String escapes: `\n \t \r \0 \\ \" \$ \u{1F600}`. `${expr}` interpolates any value using
its canonical string form (§9.3).

## 3. Grammar (EBNF)

```
program      = { item } ;
item         = [ "export" ] ( function | class | interface | binding | aiDecl | toolFn ) | import | test | statement ;
aiDecl       = "ai" ( "task" | "agent" ) NAME "(" [ params ] ")" "->" type "{" { NAME ":" expr ( NEWLINE | "," ) } "}" ;
toolFn       = "tool" function ;
import       = "import" "{" name [ "as" name ] { "," name [ "as" name ] } "}" "from" STRING ;
test         = "test" STRING block ;

function     = [ "async" ] "function" NAME [ typeParams ] "(" [ params ] ")" [ "->" type ] block ;
typeParams   = "<" typeParam { "," typeParam } ">" ;
typeParam    = NAME [ ":" type ] ;                       (* bound must be an interface *)
params       = param { "," param } ;
param        = NAME ":" type ;

class        = "class" NAME [ typeParams ] [ "implements" type { "," type } ] "{" { member } "}" ;
member       = ( "let" | "var" ) NAME ":" type [ "=" expr ]
             | "init" "(" [ params ] ")" block
             | function ;
interface    = "interface" NAME [ typeParams ] "{" { "function" NAME [typeParams] "(" [params] ")" [ "->" type ] } "}" ;

binding      = ( "let" | "var" ) NAME [ ":" type ] "=" expr ;

statement    = binding | "return" [ expr ] | "break" | "continue"
             | ifStmt | "while" expr block | "for" NAME "in" expr block
             | assignTarget assignOp expr | expr ;
ifStmt       = "if" expr block [ "else" ( ifStmt | block ) ] ;
assignOp     = "=" | "+=" | "-=" | "*=" | "/=" | "%=" ;
block        = "{" { statement } "}" ;

type         = baseType [ "?" ] ;
baseType     = NAME [ "<" type { "," type } ">" ]
             | "(" [ type { "," type } ] ")" "->" type ;

expr         = coalesce [ ( ".." | "..=" ) coalesce ] ;
coalesce     = or { "??" or } ;
or           = and { "||" and } ;
and          = equality { "&&" equality } ;
equality     = compare { ( "==" | "!=" ) compare } ;
compare      = additive { ( "<" | "<=" | ">" | ">=" ) additive } ;
additive     = term { ( "+" | "-" ) term } ;
term         = unary { ( "*" | "/" | "%" ) unary } ;
unary        = ( "-" | "!" | "await" ) unary | postfix ;
postfix      = primary { "(" [ args ] ")" | "." NAME [ "<" type { "," type } ">" ] | "[" expr "]" | "?" } ;
primary      = literal | NAME [ "<" type {"," type} ">" ] | "self" | "(" expr ")"
             | list | map | set | lambda | match ;
lambda       = "fn" "(" [ NAME [ ":" type ] { "," NAME [ ":" type ] } ] ")" [ "->" type ] ( "=>" expr | block ) ;
match        = "match" expr "{" arm { "," arm } [ "," ] "}" ;
arm          = pattern "=>" ( expr | block ) ;
pattern      = "_" | NAME | literal | "-" NUMBER | ( "Some" | "Ok" | "Err" ) "(" pattern ")" | "None" ;
```

Explicit type arguments on a call (`Box<Integer>(5)`) are only parsed after an
identifier, and only when the closing `>` is immediately followed by `(`.

## 4. Types

### 4.1 Built-in types

| Type            | Meaning                                                      |
|-----------------|--------------------------------------------------------------|
| `Integer`       | 64‑bit signed integer. Overflow is a panic, never a wrap.    |
| `Float`         | IEEE‑754 binary64.                                           |
| `String`        | Immutable sequence of Unicode code points.                   |
| `Boolean`       | `true` / `false`.                                            |
| `Void`          | The type of statements and functions that return nothing.    |
| `Never`         | The type of expressions that do not return (`panic`, `return`). |
| `List<T>`       | Growable, ordered, mutable.                                  |
| `Map<K, V>`     | Insertion‑ordered hash map. `K` ∈ {Integer, Float, String, Boolean}. |
| `Set<T>`        | Insertion‑ordered hash set. `T` ∈ {Integer, Float, String, Boolean}. |
| `Optional<T>`   | `Some(value)` or `None`. Shorthand: `T?`.                    |
| `Result<T, E>`  | `Ok(value)` or `Err(error)`.                                 |
| `Task<T>`       | A running asynchronous computation producing `T`.            |
| `(A, B) -> R`   | Function type.                                               |

User types are introduced with `class` and `interface`.

### 4.2 Inference

Local bindings infer their type from the initializer: `let n = 5` is `Integer`.
Inference is bidirectional: an expected type flows into the expression, so
`let xs: List<String> = []` and `let f: (Integer) -> Integer = fn(x) => x * 2` both
type‑check without further annotation. Empty collection literals with no expected type
are an error (`E0310 cannot infer element type`).

Function parameters and fields always require annotations. A function without
`-> Type` returns `Void`.

### 4.3 Assignability and conversions

* Types are compared **structurally for built‑ins and nominally for classes**.
* Generic types are **invariant**: `List<Circle>` is not a `List<Shape>`.
* A class value is assignable to an interface it declares with `implements`.
* `Never` is assignable to every type.
* There are **no implicit numeric conversions**. Use:
  `i.toFloat()`, `f.toInteger()` (truncates toward zero; panics on NaN/∞/out of range),
  `x.toString()`, `s.parseInteger() -> Integer?`, `s.parseFloat() -> Float?`.

### 4.4 Operators

| Operator              | Operand types                       | Result     |
|-----------------------|-------------------------------------|------------|
| `+ - * / %`           | `Integer, Integer` or `Float, Float`| same       |
| `+`                   | `String, String`                    | `String`   |
| unary `-`             | `Integer` or `Float`                | same       |
| `< <= > >=`           | Integer, Float or String pairs      | `Boolean`  |
| `== !=`               | any two values of the same type     | `Boolean`  |
| `&& \|\|` (short‑circuit) | `Boolean`                       | `Boolean`  |
| `!`                   | `Boolean`                           | `Boolean`  |
| `a ?? b`              | `T?`, `T`                           | `T`        |
| `e?`                  | `Result<T,E>` in a fn returning `Result<_,E>`; `T?` in a fn returning `_?` | `T` |
| `a..b`, `a..=b`       | `Integer`                           | `List<Integer>` (in `for`, iterated lazily) |

Integer `/` truncates toward zero; integer `/` or `%` by zero panics.
Equality is **structural** for built‑in values (lists, maps, sets, optionals, results)
and **by identity** for class instances and functions.

### 4.5 Generics

Functions, classes and interfaces may be generic. Type arguments are inferred at call
sites by unification. A type parameter may be bounded by an interface
(`function total<T: Shape>(xs: List<T>) -> Float`); members of the bound are then
callable on `T`. Generics are erased at runtime.

## 5. Declarations and bindings

* `let` introduces an immutable binding; `var` a mutable one. Reassigning a `let` is a
  compile error (`E0402`). Contents of collections remain mutable through `let` bindings
  (the *binding* is immutable, not the object).
* Inner blocks may shadow outer bindings; redeclaring a name in the same block is an
  error.
* Top‑level functions, classes and interfaces are hoisted within their module.
  Top‑level `let`/`var` bindings are module globals initialised in source order.

## 6. Functions and closures

```
function add(a: Integer, b: Integer) -> Integer { return a + b }
let twice = fn(x: Integer) => x * 2
let counter = fn() -> Integer { count += 1; return count }   -- captures `count`
```

* Every path of a non‑`Void` function must `return` (`E0501`).
* Lambdas capture enclosing locals **by reference**.
* Named functions are first‑class values; built‑in natives and methods are not (v0.1):
  wrap them in a lambda.

## 7. Control flow

`if/else`, `while`, `for name in iterable`, `break`, `continue`, `return`.

`for` iterates `List<T>` (elements), `Set<T>` (elements), `Map<K,V>` (keys, insertion
order), `String` (one‑character strings), and ranges `a..b` / `a..=b`. Mutating a
collection while iterating it iterates a snapshot (maps, sets) or observes the change
(lists, by index).

### 7.1 `match`

`match` is an expression. Arms are tried top to bottom.

```
let label = match code {
    200 => "ok",
    404 => "not found",
    _ => "other",
}
match readFile(path) {
    Ok(text) => print(text),
    Err(e) => print("failed: ${e}"),
}
```

A match on `Optional`, `Result` or `Boolean` must be exhaustive; any other subject type
requires a catch‑all arm (`_` or a binding) — error `E0601`. A block arm has type `Void`
(or `Never` if it always returns), so value‑producing arms use expressions.

## 8. Classes and interfaces

```
interface Shape {
    function area() -> Float
    function name() -> String
}

class Circle implements Shape {
    let radius: Float
    init(radius: Float) { self.radius = radius }
    function area() -> Float { return 3.14159 * self.radius * self.radius }
    function name() -> String { return "circle" }
}

let c = Circle(2.0)
```

* Construction calls the class name like a function.
* If no `init` is written, a memberwise initializer taking every field without a default,
  in declaration order, is generated.
* `let` fields can be assigned only inside `init`; `var` fields anywhere.
* `init` must assign every field that has no default (`E0703`). v0.1 checks that an assignment
  exists anywhere in `init`; a field that is still unassigned at runtime panics when read.
* Interfaces are **nominal**: a class conforms only through `implements`, and the compiler
  verifies every interface method is present with an identical signature (`E0704`).
* No class inheritance in v0.1; composition and interfaces are the reuse mechanism.

## 9. Error handling

### 9.1 Values

`Result<T, E>` and `Optional<T>` are the primary error mechanism. `?` propagates
failure to the caller; `??` supplies a default; `match` handles both cases.

### 9.2 Panics

A panic is an unrecoverable runtime error: integer overflow, division by zero, list
index out of bounds, failed `assert`, explicit `panic("msg")`, unwrap of `None`/`Err`.
A panic aborts the program, prints `panic: <message>` with an OUMUA stack trace
(`at function (file.oum:line)`), and exits with status 101. Panics are not catchable in
v0.1 (a catch mechanism is on the roadmap for task isolation).

### 9.3 Canonical string form

Used by `print`, `toString` and interpolation:
`42`, `2.0` (floats always show a decimal point), `true`, `hello` (top level) /
`"hello"` (inside a collection), `[1, 2]`, `{"a": 1}`, `#{1, 2}`, `Some(1)`, `None`,
`Ok(1)`, `Err("x")`, `Point { x: 1, y: 2 }`, `void`.

## 10. Modules

* Each file is a module. `export` marks a top‑level function, class, interface or binding
  as visible to importers.
* `import { area, Circle as C } from "./shapes"` imports from `shapes.oum` relative to the
  importing file. Import cycles are an error (`E0802`).
* A module's top‑level statements run exactly once, before the importing module's, in
  dependency order.
* The standard library is always in scope (§11); it does not need to be imported.

## 11. Standard library (v0.2)

Global functions: `print(value)`, `input(prompt) -> String?`, `panic(msg) -> Never`,
`assert(cond, msg)`, `assertEqual(actual, expected)`, `toString(value)`,
`sleep(ms) -> Task<Void>`, `awaitAll(tasks) -> Task<List<T>>`.

Methods on built‑ins (selection — complete list in `docs/STDLIB.md`):

* `Integer`: `toFloat`, `toString`, `abs`, `min`, `max`, `pow`
* `Float`: `toInteger`, `toString`, `abs`, `floor`, `ceil`, `round`, `sqrt`, `isNaN`
* `String`: `length`, `upper`, `lower`, `trim`, `contains`, `startsWith`, `endsWith`,
  `split`, `replace`, `indexOf`, `substring`, `chars`, `repeat`, `parseInteger`, `parseFloat`
* `List<T>`: `length`, `push`, `pop`, `get`, `set`, `insert`, `removeAt`, `contains`,
  `indexOf`, `slice`, `reverse`, `join`, `isEmpty`, `clear`, `map`, `filter`, `reduce`,
  `forEach`, `any`, `all`, `find`, `sortBy`, `concat`
* `Map<K,V>`: `length`, `get`, `set`, `has`, `remove`, `keys`, `values`, `isEmpty`, `getOr`
* `Set<T>`: `length`, `add`, `has`, `remove`, `toList`, `union`, `intersection`
* `Optional<T>`: `isSome`, `isNone`, `unwrap`, `unwrapOr`, `map`
* `Result<T,E>`: `isOk`, `isErr`, `unwrap`, `unwrapOr`, `unwrapErr`, `map`, `ok`

Namespaces: `math`, `fs`, `time` (incl. UTC calendar `utc`, `toIso`, `parseIso`), `env`,
`json` (`stringify`, `stringifyPretty`, typed `decode<T>`), `http`, `log`, `crypto` (SHA-256,
HMAC, secure random, UUID, constant-time compare), `encoding` (base64, hex, URL), `process`
(`run`, permissioned), and `ai` (`usage`). The complete, generated reference is `docs/STDLIB.md`.

### 11.1 Typed JSON

`json.decode<T>(text) -> Result<T, String>` parses JSON and validates it against `T` (any
serialisable type, §13.2). The type argument may be explicit or come from the expected type.
Errors give a JSON path: `$.items[2].name: expected String, found number`. Integers keep full
64-bit precision. Missing `Optional` fields decode as `None`; extra fields are ignored. A type
that cannot be decoded is a compile error (`E0340`).

Most of the standard library is written in OUMUA itself (`src/std/prelude.oum`); only
primitives are native.

## 12. Asynchronous programming

```
async function fetchBoth(a: String, b: String) -> List<String> {
    let t1 = http.get(a)          -- starts immediately
    let t2 = http.get(b)
    return [(await t1) ?? "", (await t2) ?? ""]  -- illustrative
}
```

* Calling an `async function` **starts it** and returns `Task<T>` without blocking.
* `await t` suspends the current task until `t` completes and yields its value.
* `await` is allowed inside `async` functions and at module top level.
* Tasks are cooperatively scheduled on a single thread (fibers inside the VM). There is
  no data race by construction; a task yields only at `await`.
* The program ends when the main module finishes and no runnable task or pending I/O
  remains. A panic in any task aborts the program.

## 13. AI-native constructs

AI is part of the language, but always explicit: only `ai task` and `ai agent` declarations
can reach a model, their results are typed, and failures are values.

### 13.1 Declarations

```
ai task classify(message: String) -> Ticket {
    instructions: "Turn this message into a ticket: ${message.length()} chars."   -- String expression; parameters in scope
    model: "default"        -- profile name or "provider:model"           (default "default")
    temperature: 0.2        -- 0..2                                        (provider default)
    maxTokens: 1024         -- per model call                              (4096)
    retries: 2              -- transport retries and output-correction rounds (2)
    timeoutMs: 30000        -- per model call                              (60000)
    budgetUsd: 0.05         -- spend limit for this declaration; needs pricing (none)
}

--- Searches the knowledge base.        (doc comment = tool description for the model)
tool function search(topic: String) -> String? { ... }

ai agent support(message: String) -> String {
    instructions: "..."
    tools: [search, refund]  -- `tool function`s the model may call
    approve: [refund]        -- subset that needs human approval per call
    allow: ["net"]           -- capabilities granted to tools while this agent runs
    maxSteps: 6              -- model calls before failing with max_steps (8)
}
```

Configuration values other than `instructions` must be literals (`E0349`). Unknown or duplicate
fields are errors (`E0347`, `E0348`); agent-only fields on a task are rejected with a hint.
AI declarations cannot be generic (`E0344`).

### 13.2 Types

* A declaration `ai task f(p: P) -> T` has type `(P) -> Task<Result<T, AiError>>`. Calling it
  starts the work immediately (like any async function); `await` yields the `Result`.
* Every parameter, the output `T`, and every tool parameter and result must be **serialisable**:
  primitives, `List`/`Set`/`Map`, `Optional`, `Result` and classes whose fields are serialisable
  (`E0341`). Functions, tasks and interfaces are not.
* `AiError` is a standard class with `kind: String` and `message: String`. Kinds:
  `config`, `provider`, `timeout`, `invalid_output`, `budget`, `denied`, `disabled`, `max_steps`, `tool`.

### 13.3 Execution semantics

1. The runtime sends `instructions` as the system prompt and the arguments as JSON.
2. It requests structured output by offering a `respond` tool whose JSON Schema is derived from `T`
   (non-object `T` is wrapped as `{"value": ...}`). Tasks force that tool; agents may call others first.
3. The answer is **validated against `T`** with the same decoder as `json.decode`. A mismatch is sent
   back to the model with the exact path of the error (e.g. `$.title: expected String, found number`),
   up to `retries` times, then fails with `invalid_output`.
4. Tool calls: the model's arguments are validated against the tool's parameter types *before any
   OUMUA code runs*; tools in `approve` require a yes from the host's approver; the tool then runs
   as an ordinary OUMUA function in a new task whose **capability scope is exactly the agent's
   `allow` list**. Result-returning standard functions (`fs.writeFile`, `http.get`, `process.run`…)
   return `Err("permission denied: …")` for undeclared capabilities; other ones (`fs.exists`,
   `env.get`) panic. Async work started by a tool inherits its scope. Capabilities:
   `fs.read`, `fs.write`, `net`, `process`, `env`. Host permissions still apply on top.
5. Retryable provider failures (network, 408/409/429/5xx, timeouts) are retried with exponential
   backoff; others fail immediately with `provider`.
6. Limits are checked **before** each model call, so a valid answer already received is never
   discarded: per-declaration `budgetUsd`, and run-wide `maxCostUsd` / `maxTotalTokens` from
   `oumua.toml [ai]`. A budget without pricing for the model is a `config` error.
7. Every model call is recorded in the run's usage ledger (`ai.usage()`), and, when enabled, in an
   audit log of calls, tool executions, approvals and results. API keys never appear in either.

### 13.4 Providers and configuration

Providers: `anthropic` (Messages API), `openai` (Chat Completions; `OPENAI_BASE_URL` allows
compatible servers), `ollama` (local; `OLLAMA_HOST`), `mock` (offline, deterministic).
Keys are read by the host from `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` at call time; they are not
part of source, bytecode, logs, audit records or error messages.

```toml
[ai]
default = "fast"                  # profile used by declarations without `model`
maxCostUsd = 1.0                  # optional run-wide limits
maxTotalTokens = 200000
audit = true                      # write .oumua/ai-audit.jsonl

[ai.models]
fast = "openai:<model-id>"
local = "ollama:<model-id>"

[ai.pricing]                      # USD per million input/output tokens (you supply current prices)
"openai:<model-id>" = "0.15/0.60"
```

`OUMUA_AI_MODEL` supplies the default when `oumua.toml` doesn't. CLI: `--no-ai`, `--ai-model`,
`--ai-approve=ask|all|none`, `--ai-report`, `--ai-audit[=path]`.

### 13.5 Testing AI code

`oumua test` routes every model to the mock provider unless `--live-ai` is given. The mock replays
per-declaration scripts from `tests/ai-fixtures.json` and otherwise returns the smallest value valid
for `T`:

```json
{ "support": [ { "call": [ { "name": "search", "input": { "topic": "login" } } ] },
               { "respond": "Reset the session cache." } ] }
```

Steps: `{"respond": value}`, `{"call": [{"name", "input"}]}`, `{"text": "..."}`, `{"error": "...", "retryable": true}`.

### 13.6 Planned

Memory interfaces for agents (`memory:` field), streaming responses, and multi-agent handoff are
*(planned)*; they are not accepted by the compiler today.

## 14. Tests as a language feature

```
test "addition works" {
    assertEqual(add(2, 3), 5)
}
```

`test` blocks are compiled only by `oumua test`. Each runs in isolation; a panic fails
that test and the runner continues.

## 15. Diagnostics

Every compile error has a stable code (`E0xxx`), a primary source span, and where possible a
hint. Codes are listed in `docs/DIAGNOSTICS.md`. Example:

```
error[E0301]: type mismatch: expected Float, found Integer
  --> main.oum:3:18
   |
 3 | let ratio: Float = 1
   |                    ^ write 1.0 for a Float literal, or use .toFloat()
```

## 16. Debugging

`oumua debug` (and Studio) provide breakpoints, step into/over/out, variable inspection (scoped
locals, captured variables, globals), the call stack, execution tracing and post-mortem
inspection of panics. Bytecode v2 carries the needed debug information; `oumua build --release`
strips it (line tables remain so stack traces still work).

## 17. Execution model and bytecode

Pipeline: source → tokens → AST → typed AST → OUMUA IR → bytecode → VM.
The `.oumb` format, instruction set and VM semantics are specified in
`docs/ARCHITECTURE.md §Bytecode`. The bytecode is independent of the host implementation
language and is the intended input for future WebAssembly and native back ends.

## 18. Known limitations (v0.2)

* No class inheritance; no user‑defined enums/sum types (planned for v0.2).
* No catchable panics; no tuples; no pattern matching on class fields.
* Native functions and methods are not first‑class values.
* `extend` and `namespace` blocks are available only to the standard library.
* No `Hashable` bound yet: user generics cannot be generic over `Map` keys or `Set` elements.
* There is no dynamic JSON value type yet; decoding is always into a declared type.
* Strings are indexed by code point in O(n) time.
* Single‑threaded cooperative concurrency.
