# Pattern matching
<!-- lesson: {"id": "intermediate-03-pattern-matching", "title": "Pattern matching", "level": "intermediate", "order": 3, "minutes": 20, "tags": ["match"], "related": ["intermediate-02-results-and-errors", "intermediate-04-classes"], "docs": ["language/pattern-matching"], "ai": false} -->

`match` checks a value against patterns and runs the first arm that fits. The compiler makes sure you didn't forget a case.

## Objectives

- Match literals, bindings and `_`
- Match nested optionals and results
- Use block arms for side effects

## Prerequisites

- [Results and error handling](#/intermediate-02-results-and-errors)

## Steps

### 1. Literals and catch-alls

```oumua
function sizeName(n: Integer) -> String {
    return match n {
        0 => "empty",
        1 => "single",
        _ => "many",
    }
}
print(sizeName(1))
print(sizeName(7))
```

### 2. Binding the value

A name in a pattern captures the value:

```oumua
let command = "jump"
let reply = match command {
    "quit" => "bye",
    other => "unknown: ${other}",
}
print(reply)
```

### 3. Nested patterns

```oumua
let r: Result<Integer?, String> = Ok(None)
print(match r {
    Ok(Some(v)) => "value ${v}",
    Ok(None) => "nothing",
    Err(e) => "error ${e}",
})
```

### 4. Exhaustiveness

A `match` on a Boolean, optional or result must cover every case; other types need a `_` arm. Remove the `Err(e)` arm above and the compiler reports `E0601`.

## The complete program

```oumua
function respond(input: String) -> String {
    let words = input.trim().lower().split(" ")
    let verb = words.first() ?? ""
    let arg = words.get(1)
    return match verb {
        "hello" => "Hi there!",
        "add" => match arg {
            Some(item) => "Added ${item} to your list.",
            None => "Add what?",
        },
        "count" => match arg.map(fn(a) => a.parseInteger()) {
            Some(Some(n)) => "Counting to ${n}: ${range(1, n, true)}",
            Some(None) => "That's not a number.",
            None => "Count to what?",
        },
        "" => "Say something!",
        other => "I don't know how to ${other}.",
    }
}

for line in ["Hello", "add milk", "add", "count 4", "count lots", "dance", "  "] {
    print("> ${line.trim()}")
    print(respond(line))
}
```

## Expected output

```text
> Hello
Hi there!
> add milk
Added milk to your list.
> add
Add what?
> count 4
Counting to 4: [1, 2, 3, 4]
> count lots
That's not a number.
> dance
I don't know how to dance.
> 
Say something!
```

## Common mistakes

- Forgetting the catch-all arm on strings or numbers.
- Putting `_` first — later arms then never run.
- Expecting block arms to produce a value; block arms have type `Void`.

## Exercises

1. Write `quadrant(x: Integer, y: Integer) -> String` using a `match` on `x > 0` with nested matches on `y > 0`.
2. Match a `Result<Integer, String>` and print `even`, `odd` or the error.

## Solutions

### Exercise 1

```oumua
function quadrant(x: Integer, y: Integer) -> String {
    return match x > 0 {
        true => match y > 0 { true => "I", false => "IV" },
        false => match y > 0 { true => "II", false => "III" },
    }
}
print(quadrant(3, -2))
```

Output:

```text
IV
```

### Exercise 2

```oumua
let r: Result<Integer, String> = Ok(7)
print(match r {
    Ok(n) => match n % 2 == 0 { true => "even", false => "odd" },
    Err(e) => e,
})
```

Output:

```text
odd
```

## Learn more

- [Pattern matching](/docs/#/language/pattern-matching)

## Related tutorials

- [intermediate-02-results-and-errors](#/intermediate-02-results-and-errors)
- [intermediate-04-classes](#/intermediate-04-classes)
