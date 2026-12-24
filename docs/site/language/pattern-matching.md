# Pattern matching

`match` compares a value against patterns, top to bottom, and evaluates the first arm that fits.

```oumua
function httpText(code: Integer) -> String {
    return match code {
        200 => "OK",
        301 => "Moved",
        404 => "Not Found",
        _ => "Status ${code}",
    }
}
print(httpText(404))
print(httpText(418))
```

## Patterns

| Pattern | Matches |
|---|---|
| `_` | anything (ignored) |
| `name` | anything, and binds it to `name` |
| `42`, `"text"`, `true`, `-1` | an equal literal |
| `Some(p)` / `None` | an optional |
| `Ok(p)` / `Err(p)` | a result |

Patterns nest:

```oumua
let lookup: Result<Integer?, String> = Ok(Some(3))
let text = match lookup {
    Ok(Some(n)) => "found ${n}",
    Ok(None) => "missing",
    Err(e) => "failed: ${e}",
}
print(text)
```

## Exhaustiveness

A `match` on a `Boolean`, optional or result must cover every case; any other type needs a catch-all (`_` or a binding). Missing cases are a compile-time error (`E0601`), so adding a case never silently falls through.

## Block arms

An arm can be a block of statements. Block arms have type `Void`, so use them for effects:

```oumua
let r: Result<String, String> = Err("disk full")
match r {
    Ok(v) => print(v),
    Err(e) => {
        print("warning: ${e}")
        print("continuing without saving")
    },
}
```

## Matching on strings

```oumua
function command(input: String) -> String {
    return match input.trim().lower() {
        "help" => "Commands: help, quit",
        "quit" => "Bye",
        other => "Unknown command: ${other}",
    }
}
print(command("  HELP "))
print(command("dance"))
```
