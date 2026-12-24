# Testing

Tests are part of the language. A `test "name" { ... }` block can live next to the code it tests or in `tests/`.

```oumua
function slugify(title: String) -> String {
    return title.trim().lower().replace(" ", "-")
}

test "slugify lowercases and joins words" {
    assertEqual(slugify("  Hello World "), "hello-world")
}

test "slugify leaves simple words alone" {
    assert(slugify("oumua") == "oumua", "unexpected change")
}
```

Run all tests with `oumua test` (default: `tests/**/*.oum`) or the **Test** button in Studio; pass file names to run some of them. Test blocks are only compiled in test mode, so they never ship in your program.

## Assertions

- `assert(condition, message)` fails the test with the message when the condition is false.
- `assertEqual(actual, expected)` compares structurally and prints both values on failure.
- Any panic in a test fails that test; the runner continues with the next one.

## Testing errors

```oumua
function parsePercent(s: String) -> Result<Integer, String> {
    let n = s.parseInteger() ?? -1
    if n < 0 || n > 100 { return Err("out of range") }
    return Ok(n)
}

test "rejects out-of-range values" {
    assertEqual(parsePercent("120"), Err("out of range"))
    assertEqual(parsePercent("50"), Ok(50))
}
```

## Testing async code

Tests can `await`:

```oumua
async function delayed(n: Integer) -> Integer {
    await sleep(1)
    return n
}

test "await inside a test" {
    assertEqual(await delayed(3), 3)
}
```

## Testing AI code

`oumua test` never calls a real model unless you pass `--live-ai`. AI declarations get answers from the mock provider, or from scripted fixtures in `tests/ai-fixtures.json`. See [Testing AI](#/ai/testing).

## In CI

```sh
oumua install --frozen
oumua check
oumua test
```

`oumua test` exits non-zero when any test fails.
