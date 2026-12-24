# Results and error handling
<!-- lesson: {"id": "intermediate-02-results-and-errors", "title": "Results and error handling", "level": "intermediate", "order": 2, "minutes": 25, "tags": ["errors"], "related": ["intermediate-01-optionals", "intermediate-03-pattern-matching"], "docs": ["language/errors", "reference/errors"], "ai": false} -->

Operations that can fail return `Result<T, E>`: `Ok(value)` or `Err(error)`. Failures are values you handle, not exceptions that surprise you.

## Objectives

- Return `Ok` and `Err` from your own functions
- Propagate errors with `?`
- Tell recoverable errors apart from panics

## Prerequisites

- [Optionals](#/intermediate-01-optionals)

## Steps

### 1. Returning a Result

```oumua
function divide(a: Integer, b: Integer) -> Result<Integer, String> {
    if b == 0 { return Err("cannot divide by zero") }
    return Ok(a / b)
}
print(divide(10, 2))
print(divide(1, 0))
```

### 2. Handling it

```oumua
function divide(a: Integer, b: Integer) -> Result<Integer, String> {
    if b == 0 { return Err("cannot divide by zero") }
    return Ok(a / b)
}
match divide(9, 3) {
    Ok(v) => print("result ${v}"),
    Err(e) => print("error: ${e}"),
}
print(divide(1, 0).unwrapOr(-1))
```

### 3. Propagating with ?

Inside a function that returns a `Result`, `expr?` gives the `Ok` value or returns the `Err` immediately:

```oumua
function parse(s: String) -> Result<Integer, String> {
    let n = s.parseInteger()
    if n.isNone() { return Err("not a number: ${s}") }
    return Ok(n.unwrap())
}
function sum(a: String, b: String) -> Result<Integer, String> {
    return Ok(parse(a)? + parse(b)?)
}
print(sum("2", "40"))
print(sum("2", "x"))
```

### 4. Panics are for bugs

A *panic* (integer overflow, a bad index, `unwrap()` on an error) stops the program. Use `Result` for things that can legitimately go wrong — bad input, missing files, network problems — and fix the code when you see a panic.

## The complete program

```oumua
class Transfer {
    let from: String
    let to: String
    let cents: Integer
}

function validate(t: Transfer, balances: Map<String, Integer>) -> Result<Transfer, String> {
    if t.cents <= 0 { return Err("amount must be positive") }
    let available = balances.get(t.from) ?? -1
    if available < 0 { return Err("unknown account ${t.from}") }
    if !balances.has(t.to) { return Err("unknown account ${t.to}") }
    if available < t.cents { return Err("insufficient funds in ${t.from}") }
    return Ok(t)
}

function apply(t: Transfer, balances: Map<String, Integer>) -> Result<Integer, String> {
    let ok = validate(t, balances)?
    balances.set(ok.from, (balances.get(ok.from) ?? 0) - ok.cents)
    balances.set(ok.to, (balances.get(ok.to) ?? 0) + ok.cents)
    return Ok(balances.get(ok.from) ?? 0)
}

let balances = {"alice": 5000, "bob": 1200}
let requests = [Transfer("alice", "bob", 1500), Transfer("bob", "carol", 100), Transfer("bob", "alice", 9000), Transfer("alice", "bob", 0)]
for t in requests {
    match apply(t, balances) {
        Ok(left) => print("ok: ${t.from} has ${left} left"),
        Err(e) => print("rejected: ${e}"),
    }
}
print(balances)
```

## Expected output

```text
ok: alice has 3500 left
rejected: unknown account carol
rejected: insufficient funds in bob
rejected: amount must be positive
{"alice": 3500, "bob": 2700}
```

## Common mistakes

- Using `?` in a function that doesn't return a `Result` or optional (`E0520`).
- Calling `unwrap()` on a `Result` that could be `Err`.
- Using panics for expected failures such as invalid user input.

## Exercises

1. Write `safeRoot(x: Float) -> Result<Float, String>` that rejects negative numbers.
2. Write `parseAll(items: List<String>) -> Result<List<Integer>, String>` that fails on the first invalid item.

## Solutions

### Exercise 1

```oumua
function safeRoot(x: Float) -> Result<Float, String> {
    if x < 0.0 { return Err("negative input: ${x}") }
    return Ok(x.sqrt())
}
print(safeRoot(9.0))
print(safeRoot(-1.0))
```

Output:

```text
Ok(3.0)
Err("negative input: -1.0")
```

### Exercise 2

```oumua
function parseAll(items: List<String>) -> Result<List<Integer>, String> {
    var out: List<Integer> = []
    for s in items {
        let n = s.parseInteger()
        if n.isNone() { return Err("invalid: ${s}") }
        out.push(n.unwrap())
    }
    return Ok(out)
}
print(parseAll(["1", "2"]))
print(parseAll(["1", "x", "3"]))
```

Output:

```text
Ok([1, 2])
Err("invalid: x")
```

## Learn more

- [Errors and optionals](/docs/#/language/errors)
- [Error codes](/docs/#/reference/errors)

## Related tutorials

- [intermediate-01-optionals](#/intermediate-01-optionals)
- [intermediate-03-pattern-matching](#/intermediate-03-pattern-matching)
