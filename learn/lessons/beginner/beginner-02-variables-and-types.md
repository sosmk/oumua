# Variables and types
<!-- lesson: {"id": "beginner-02-variables-and-types", "title": "Variables and types", "level": "beginner", "order": 2, "minutes": 15, "tags": ["basics", "types"], "related": ["beginner-01-hello-world", "beginner-03-strings"], "docs": ["language/variables", "language/types"], "ai": false} -->

Programs remember things in variables. OUMUA checks the type of every value before the program runs.

## Objectives

- Create immutable bindings with `let` and mutable ones with `var`
- Recognise the basic types: Integer, Float, String, Boolean
- Read type errors from the compiler

## Prerequisites

- [Hello, world](#/beginner-01-hello-world)

## Steps

### 1. let and var

```oumua
let city = "Lisbon"      -- can't change
var visitors = 10       -- can change
visitors = visitors + 5
print("${city} has ${visitors} visitors")
```

Assigning to a `let` binding is a compile-time error.

### 2. Basic types

The compiler infers each type from the value:

```oumua
let count = 3          -- Integer
let price = 2.5        -- Float
let title = "Tea"      -- String
let inStock = true     -- Boolean
print("${count} x ${title} at ${price}: ${inStock}")
```

### 3. Annotations

You can write the type yourself after a colon:

```oumua
let year: Integer = 2026
var temperature: Float = 21.5
temperature = 23.0
print("${year} ${temperature}")
```

### 4. Types don't mix silently

`Integer` and `Float` never convert automatically. Convert explicitly:

```oumua
let items = 3
let unitPrice = 2.5
let total = items.toFloat() * unitPrice
print(total)
```

## The complete program

```oumua
let shop = "Corner Café"
let cups = 4
let pricePerCup = 2.25
var stamps = 7
stamps = stamps + cups
let total = cups.toFloat() * pricePerCup
let freeCoffee = stamps >= 10
print("${shop}: ${cups} cups cost ${total}")
print("Stamps: ${stamps}, free coffee: ${freeCoffee}")
```

## Expected output

```text
Corner Café: 4 cups cost 9.0
Stamps: 11, free coffee: true
```

## Common mistakes

- Changing a `let` binding — use `var` if the value must change.
- Multiplying an `Integer` by a `Float` without `.toFloat()` — the compiler reports a type error.
- Expecting `7 / 2` to be `3.5`: integer division gives `3`. Use `7.0 / 2.0`.

## Exercises

1. Create a `var score` starting at 0, add 10 three times, and print it.
2. Compute the average of the integers 4, 8 and 9 as a Float and print it.

## Solutions

### Exercise 1

```oumua
var score = 0
score = score + 10
score = score + 10
score = score + 10
print(score)
```

Output:

```text
30
```

### Exercise 2

```oumua
let a = 4
let b = 8
let c = 9
let average = (a + b + c).toFloat() / 3.0
print(average)
```

Output:

```text
7.0
```

## Learn more

- [Variables](/docs/#/language/variables)
- [Types and inference](/docs/#/language/types)

## Related tutorials

- [beginner-01-hello-world](#/beginner-01-hello-world)
- [beginner-03-strings](#/beginner-03-strings)
