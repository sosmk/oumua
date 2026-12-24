# Errors and optionals

OUMUA has no `null` and no exceptions. Absence is an **optional** (`T?`), and recoverable failure is a **result** (`Result<T, E>`). Unrecoverable bugs are **panics**.

## Optionals

```oumua
let ages = {"ada": 36}
let age: Integer? = ages.get("bob")       -- None
print(age ?? 0)                           -- default with ??
print(age.isSome())
match ages.get("ada") {
    Some(a) => print("ada is ${a}"),
    None => print("unknown"),
}
let doubled = ages.get("ada").map(fn(a) => a * 2)   -- Integer?
print(doubled ?? 0)
```

`unwrap()` returns the value or panics if there is none; use it only when absence is a bug.

## Results

```oumua
function parseAge(text: String) -> Result<Integer, String> {
    let n = text.parseInteger() ?? -1
    if n < 0 || n > 150 { return Err("not a valid age: ${text}") }
    return Ok(n)
}

match parseAge("42") {
    Ok(a) => print("age ${a}"),
    Err(e) => print("error: ${e}"),
}
print(parseAge("abc").isErr())
print(parseAge("7").unwrapOr(0))
```

## Propagating with `?`

Inside a function that returns a `Result` (or an optional), `expr?` unwraps a success value or returns the failure to the caller:

```oumua
function parsePair(a: String, b: String) -> Result<Integer, String> {
    let x = a.parseInteger() ?? -1
    if x < 0 { return Err("bad first number") }
    let y = parseNumber(b)?
    return Ok(x + y)
}

function parseNumber(s: String) -> Result<Integer, String> {
    let n = s.parseInteger()
    if n.isNone() { return Err("not a number: ${s}") }
    return Ok(n.unwrap())
}

print(parsePair("2", "3"))
print(parsePair("2", "x"))
```

## Panics

A panic stops the program with a message and stack trace. Panics come from bugs: integer overflow, division by zero, out-of-bounds indexing, `unwrap()` on `None`/`Err`, or `panic("...")`. They can't be caught; fix the cause or check first (`list.get(i)` instead of `list[i]`).

```oumua
function checkedDivide(a: Integer, b: Integer) -> Result<Integer, String> {
    if b == 0 { return Err("division by zero") }
    return Ok(a / b)
}
print(checkedDivide(10, 0))
```

## Standard library conventions

Operations that can fail for reasons outside your program (files, network, parsing, AI calls) return `Result`. Lookups return optionals.
