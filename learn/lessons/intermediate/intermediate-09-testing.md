# Testing your code
<!-- lesson: {"id": "intermediate-09-testing", "title": "Testing your code", "level": "intermediate", "order": 9, "minutes": 25, "tags": ["testing"], "related": ["intermediate-08-json", "advanced-01-generics"], "docs": ["advanced/testing"], "ai": false} -->

Tests are part of the language. You write `test` blocks with assertions, and `oumua test` runs them.

## Objectives

- Write `test` blocks with `assert` and `assertEqual`
- Test success and failure paths
- Run tests in Studio and the CLI

## Prerequisites

- [Working with JSON data](#/intermediate-08-json)

## Steps

### 1. A first test

```oumua
function add(a: Integer, b: Integer) -> Integer { return a + b }

test "add works" {
    assertEqual(add(2, 3), 5)
}
```

Run with **Test** in Studio or `oumua test`. Test blocks are only compiled when testing.

### 2. Testing errors

```oumua
function percent(s: String) -> Result<Integer, String> {
    let n = s.parseInteger() ?? -1
    if n < 0 || n > 100 { return Err("out of range") }
    return Ok(n)
}

test "valid percentage" {
    assertEqual(percent("40"), Ok(40))
}

test "invalid percentage" {
    assertEqual(percent("140"), Err("out of range"))
    assert(percent("abc").isErr(), "letters must fail")
}
```

### 3. What a failure looks like

A failing `assertEqual` prints the actual and expected values; the runner keeps going and reports all failures at the end, with a non-zero exit code for CI.

### 4. Where tests live

Put tests in `tests/*.oum` and import the functions they check (export them from `src/`). Small modules can also keep tests next to the code.

## The complete program

```oumua
-- The code under test. Its tests are in the next block; run them with `oumua test`.
function password(p: String) -> Result<String, String> {
    if p.length() < 10 { return Err("too short") }
    if p.lower() == p { return Err("needs an upper-case letter") }
    if !p.chars().any(fn(c) => "0123456789".contains(c)) { return Err("needs a digit") }
    return Ok(p)
}

for p in ["short", "alllowercase1", "NoDigitsHere", "Valid1Password"] {
    print("${p}: ${password(p)}")
}
```

## Expected output

```text
short: Err("too short")
alllowercase1: Err("needs an upper-case letter")
NoDigitsHere: Err("needs a digit")
Valid1Password: Ok("Valid1Password")
```

## Common mistakes

- Testing only the happy path — add a test per kind of failure.
- Tests that depend on each other's state; each test should set up what it needs.
- Asserting on printed output instead of return values.

## Exercises

1. Write tests for `password` covering each error message and one valid password.
2. Write a function `clamp(x, lo, hi)` with three tests: below, inside and above the range.

## Solutions

### Exercise 1

```oumua
function password(p: String) -> Result<String, String> {
    if p.length() < 10 { return Err("too short") }
    if p.lower() == p { return Err("needs an upper-case letter") }
    if !p.chars().any(fn(c) => "0123456789".contains(c)) { return Err("needs a digit") }
    return Ok(p)
}

test "too short" { assertEqual(password("Ab1"), Err("too short")) }
test "needs upper case" { assertEqual(password("abcdefghij1"), Err("needs an upper-case letter")) }
test "needs a digit" { assertEqual(password("Abcdefghijk"), Err("needs a digit")) }
test "valid" { assert(password("Abcdefghij1").isOk(), "should be valid") }
```

### Exercise 2

```oumua
function clamp(x: Integer, lo: Integer, hi: Integer) -> Integer {
    return x.max(lo).min(hi)
}

test "below" { assertEqual(clamp(-5, 0, 10), 0) }
test "inside" { assertEqual(clamp(5, 0, 10), 5) }
test "above" { assertEqual(clamp(50, 0, 10), 10) }
```

## Learn more

- [Testing](/docs/#/advanced/testing)

## Related tutorials

- [intermediate-08-json](#/intermediate-08-json)
- [advanced-01-generics](#/advanced-01-generics)
