# Language tour

A tour of OUMUA by example. The [specification](#/reference/spec) is the precise reference.

## Values and bindings

```oumua
let name = "OUMUA"          -- immutable, type inferred as String
var count: Integer = 0      -- mutable, explicit type
count = count + 1
let ratio = 3.0 / 4.0       -- Float
let ok = count > 0 && name.length() == 5
print("${name} ${count} ${ratio} ${ok}")
```

Built-in types: `Integer` (checked 64-bit), `Float`, `String`, `Boolean`, `List<T>`, `Map<K, V>`, `Set<T>`, `T?` (optional), `Result<T, E>`, `Task<T>`. There are no implicit conversions between `Integer` and `Float`; use `.toFloat()` and `.toInteger()`.

## Collections

```oumua
let primes = [2, 3, 5, 7]
let ages: Map<String, Integer> = {"ada": 36, "linus": 21}
let doubled = primes.map(fn(p) => p * 2).filter(fn(p) => p > 5)
print(doubled)
print(ages.get("ada") ?? 0)
for i in 0..3 { print(i) }
```

## Functions and closures

```oumua
function add(a: Integer, b: Integer) -> Integer {
    return a + b
}

var total = 0
let addToTotal = fn(x: Integer) { total = total + x }
addToTotal(add(2, 3))
print(total)
```

## Control flow and match

`if` is a statement; `match` is an expression and must be exhaustive.

```oumua
function describe(code: Integer) -> String {
    return match code {
        200 => "ok",
        404 => "not found",
        _ => "other",
    }
}

let n = 7
if n % 2 == 0 { print("even") } else { print("odd") }
print(describe(404))
```

## Optional values and errors

Failures are values. `?` propagates them, `??` gives a default, `match` handles both cases.

```oumua
function parsePort(text: String) -> Result<Integer, String> {
    let n = text.parseInteger() ?? -1
    if n <= 0 || n > 65535 { return Err("invalid port: ${text}") }
    return Ok(n)
}

function portPlusOne(text: String) -> Result<Integer, String> {
    let p = parsePort(text)?      -- returns the Err to the caller
    return Ok(p + 1)
}

match parsePort("8080") {
    Ok(p) => print("port ${p}"),
    Err(e) => print("error: ${e}"),
}
```

A panic (integer overflow, out-of-bounds index, `panic("...")`) is an unrecoverable bug: the program stops with a stack trace.

## Classes and interfaces

```oumua
interface Shape {
    function area() -> Float
}

class Rect implements Shape {
    let w: Float
    let h: Float
    function area() -> Float { return self.w * self.h }
}

class Circle implements Shape {
    let r: Float
    function area() -> Float { return math.pi * self.r * self.r }
}

let shapes: List<Shape> = [Rect(2.0, 3.0), Circle(1.0)]
for s in shapes { print(s.area()) }
```

No inheritance: reuse comes from interfaces and composition. Generic functions and classes can require interfaces:

```oumua
function largest<T>(items: List<T>, size: (T) -> Integer) -> T? {
    var best: T? = None
    var bestSize = 0
    for it in items {
        if size(it) >= bestSize { best = Some(it); bestSize = size(it) }
    }
    return best
}
print(largest(["a", "abc", "ab"], fn(s) => s.length()))
```

## Modules

Each file is a module. `export` makes a declaration importable:

```text
-- src/greeting.oum
export function greet(name: String) -> String { return "Hello, " + name }

-- src/main.oum
import { greet } from "./greeting"
print(greet("World"))
```

Packages are imported by name (`import { x } from "jsonkit"`) after `oumua add jsonkit`.

## Async

```oumua
async function slowDouble(n: Integer) -> Integer {
    await sleep(10)
    return n * 2
}

let a = slowDouble(1)       -- starts immediately
let b = slowDouble(2)
print((await a) + (await b))
```

Tasks run cooperatively on one thread: no data races.

## AI

AI is explicit and typed. An `ai task` returns `Task<Result<T, AiError>>`; the output is validated against `T`.

```oumua
class Summary {
    let title: String
    let keyPoints: List<String>
}

ai task summarize(text: String) -> Summary {
    instructions: "Summarize this text: ${text}"
    retries: 1
}

let r = await summarize("OUMUA is a programming language with AI built in.")
match r {
    Ok(s) => print(s.title),
    Err(e) => print("AI failed (${e.kind}): ${e.message}"),
}
```

Without a configured provider, programs use the offline mock provider. See [AI](#/reference/ai) for providers, agents, tools, approvals and budgets.

## Tests

```oumua
function square(x: Integer) -> Integer { return x * x }

test "squares" {
    assertEqual(square(4), 16)
}
```

Run them with `oumua test` or the **Test** button in Studio.
