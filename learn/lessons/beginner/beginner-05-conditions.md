# Making decisions
<!-- lesson: {"id": "beginner-05-conditions", "title": "Making decisions", "level": "beginner", "order": 5, "minutes": 15, "tags": ["control-flow"], "related": ["beginner-04-numbers", "beginner-06-loops"], "docs": ["language/control-flow", "language/pattern-matching"], "ai": false} -->

Programs react to data. `if` runs code only when a condition is true; `match` chooses between values.

## Objectives

- Write `if`, `else if` and `else`
- Combine conditions with `&&`, `||` and `!`
- Choose a value with `match`

## Prerequisites

- [Numbers and math](#/beginner-04-numbers)

## Steps

### 1. if and else

```oumua
let temperature = 26
if temperature > 25 {
    print("It's hot")
} else {
    print("It's fine")
}
```

### 2. else if

```oumua
let score = 74
if score >= 90 {
    print("A")
} else if score >= 70 {
    print("B")
} else {
    print("C")
}
```

### 3. Combining conditions

```oumua
let age = 20
let hasTicket = true
if age >= 18 && hasTicket {
    print("Welcome")
}
if !hasTicket || age < 18 {
    print("Sorry")
}
```

### 4. Choosing a value with match

`match` is an expression, so it produces a value:

```oumua
let day = 6
let kind = match day {
    6 => "weekend",
    7 => "weekend",
    _ => "weekday",
}
print(kind)
```

`_` matches anything else.

## The complete program

```oumua
function ticketPrice(age: Integer, student: Boolean) -> Integer {
    if age < 6 {
        return 0
    } else if age < 18 || student {
        return 8
    } else if age >= 65 {
        return 9
    }
    return 14
}

function label(price: Integer) -> String {
    return match price {
        0 => "free",
        _ => "${price} EUR",
    }
}

print("Age 4: ${label(ticketPrice(4, false))}")
print("Age 16: ${label(ticketPrice(16, false))}")
print("Age 22 student: ${label(ticketPrice(22, true))}")
print("Age 40: ${label(ticketPrice(40, false))}")
print("Age 70: ${label(ticketPrice(70, false))}")
```

## Expected output

```text
Age 4: free
Age 16: 8 EUR
Age 22 student: 8 EUR
Age 40: 14 EUR
Age 70: 9 EUR
```

## Common mistakes

- Using `=` (assignment) instead of `==` (comparison).
- Writing a condition that isn't a Boolean, such as `if count { ... }` — write `if count > 0`.
- Forgetting `_` in a `match` on numbers or strings; the compiler requires a catch-all.

## Exercises

1. Print `fizz` if a number is divisible by 3, `buzz` if by 5, `fizzbuzz` if by both, otherwise the number — for 15.
2. Use `match` to turn a traffic light colour ("red", "yellow", "green") into an action.

## Solutions

### Exercise 1

```oumua
let n = 15
if n % 15 == 0 {
    print("fizzbuzz")
} else if n % 3 == 0 {
    print("fizz")
} else if n % 5 == 0 {
    print("buzz")
} else {
    print(n)
}
```

Output:

```text
fizzbuzz
```

### Exercise 2

```oumua
let light = "yellow"
let action = match light {
    "red" => "stop",
    "yellow" => "slow down",
    "green" => "go",
    _ => "unknown light",
}
print(action)
```

Output:

```text
slow down
```

## Learn more

- [Conditions and loops](/docs/#/language/control-flow)
- [Pattern matching](/docs/#/language/pattern-matching)

## Related tutorials

- [beginner-04-numbers](#/beginner-04-numbers)
- [beginner-06-loops](#/beginner-06-loops)
