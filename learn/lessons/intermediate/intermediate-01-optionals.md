# Optionals: values that might be missing
<!-- lesson: {"id": "intermediate-01-optionals", "title": "Optionals: values that might be missing", "level": "intermediate", "order": 1, "minutes": 20, "tags": ["optionals", "errors"], "related": ["beginner-10-first-project", "intermediate-02-results-and-errors"], "docs": ["language/errors", "language/pattern-matching"], "ai": false} -->

OUMUA has no `null`. When a value might be absent, its type says so: `String?` is either `Some(text)` or `None`. The compiler makes you handle both.

## Objectives

- Recognise optional types (`T?`)
- Provide defaults with `??`
- Handle both cases with `match`, `map` and `isSome`

## Prerequisites

- [Maps and sets](#/beginner-09-maps-and-sets)

## Steps

### 1. Where optionals come from

Lookups that can fail return optionals:

```oumua
let ages = {"ada": 36}
let a = ages.get("ada")        -- Integer?
let b = ages.get("bob")        -- None
let first = [3, 4].first()     -- Integer?
let n = "12".parseInteger()    -- Integer?
print("${a ?? 0} ${b ?? 0} ${first ?? 0} ${n ?? 0}")
```

### 2. Defaults with ??

```oumua
let nickname: String? = None
print(nickname ?? "friend")
```

### 3. Matching

```oumua
let found = ["ada", "grace"].find(fn(n) => n.startsWith("g"))
match found {
    Some(name) => print("found ${name}"),
    None => print("nobody"),
}
```

### 4. Transforming

`map` transforms the value if there is one:

```oumua
let price: Integer? = Some(400)
let withTax = price.map(fn(p) => p * 120 / 100)
print(withTax ?? 0)
print(price.isSome())
```

## The complete program

```oumua
class Contact {
    let name: String
    let email: String?
    let phone: String?
}

function reach(c: Contact) -> String {
    return match c.email {
        Some(e) => "email ${e}",
        None => match c.phone {
            Some(p) => "call ${p}",
            None => "no contact details",
        },
    }
}

let book = [
    Contact("Ada", Some("ada@example.com"), None),
    Contact("Grace", None, Some("555-0100")),
    Contact("Linus", None, None),
]
for c in book { print("${c.name}: ${reach(c)}") }
let domain = book[0].email.map(fn(e) => e.split("@")[1])
print("Ada's domain: ${domain ?? "unknown"}")
```

## Expected output

```text
Ada: email ada@example.com
Grace: call 555-0100
Linus: no contact details
Ada's domain: example.com
```

## Common mistakes

- Calling `unwrap()` without being sure there's a value — it stops the program on `None`.
- Forgetting the annotation on `let x: String? = None`.
- Trying to use a `String?` where a `String` is needed; handle `None` first.

## Exercises

1. Write `initial(name: String?) -> String` returning the first letter in upper case, or `?` when there is no name.
2. From `{"a": 1, "c": 3}` print the values for keys `a`, `b`, `c`, using 0 for missing ones.

## Solutions

### Exercise 1

```oumua
function initial(name: String?) -> String {
    return name.map(fn(n) => n.substring(0, 1).upper()) ?? "?"
}
print(initial(Some("grace")))
print(initial(None))
```

Output:

```text
G
?
```

### Exercise 2

```oumua
let m = {"a": 1, "c": 3}
for k in ["a", "b", "c"] { print("${k}=${m.get(k) ?? 0}") }
```

Output:

```text
a=1
b=0
c=3
```

## Learn more

- [Errors and optionals](/docs/#/language/errors)
- [Pattern matching](/docs/#/language/pattern-matching)

## Related tutorials

- [beginner-10-first-project](#/beginner-10-first-project)
- [intermediate-02-results-and-errors](#/intermediate-02-results-and-errors)
