# Lambdas and data pipelines
<!-- lesson: {"id": "intermediate-06-lambdas-and-pipelines", "title": "Lambdas and data pipelines", "level": "intermediate", "order": 6, "minutes": 25, "tags": ["functions", "collections"], "related": ["intermediate-05-interfaces", "intermediate-07-modules-and-packages"], "docs": ["language/functions", "language/collections"], "ai": false} -->

Functions are values. Combined with `map`, `filter`, `reduce` and friends, they let you express data processing as a readable pipeline.

## Objectives

- Write lambdas with `fn(x) => ...` and block bodies
- Pass functions as arguments and return them
- Chain collection operations into pipelines

## Prerequisites

- [Interfaces and composition](#/intermediate-05-interfaces)

## Steps

### 1. Lambda syntax

```oumua
let double = fn(x: Integer) => x * 2
let describe = fn(x: Integer) -> String {
    let parity = match x % 2 == 0 { true => "even", false => "odd" }
    return "${x} is ${parity}"
}
print(double(21))
print(describe(7))
```

### 2. Functions as parameters

```oumua
function applyTwice(f: (Integer) -> Integer, x: Integer) -> Integer {
    return f(f(x))
}
print(applyTwice(fn(n) => n + 3, 10))
```

### 3. Closures

A lambda can use and change variables from where it was created:

```oumua
function makeCounter() -> () -> Integer {
    var count = 0
    return fn() {
        count += 1
        return count
    }
}
let next = makeCounter()
next()
print(next())
```

### 4. Pipelines

```oumua
let words = ["Kiwi", "apple", "Banana", "cherry", "apple"]
let result = words
    .map(fn(w) => w.lower())
    .distinct()
    .filter(fn(w) => w.length() > 4)
    .sortBy(fn(a, b) => a < b)
print(result)
```

## The complete program

```oumua
class Sale {
    let region: String
    let product: String
    let units: Integer
    let priceCents: Integer
}

let sales = [
    Sale("north", "tea", 10, 350),
    Sale("south", "tea", 4, 350),
    Sale("north", "cake", 3, 425),
    Sale("east", "coffee", 12, 300),
    Sale("south", "cake", 7, 425),
]

let revenue = fn(s: Sale) => s.units * s.priceCents
let total = sales.map(revenue).reduce(0, fn(a, b) => a + b)
let big = sales.filter(fn(s) => revenue(s) > 2000).map(fn(s) => "${s.region}/${s.product}")
let regions = sales.map(fn(s) => s.region).distinct().sortBy(fn(a, b) => a < b)
let byRegion = regions.map(fn(r) => "${r}: ${sales.filter(fn(s) => s.region == r).map(revenue).reduce(0, fn(a, b) => a + b)}")
let best = sales.sortBy(fn(a, b) => revenue(a) > revenue(b)).first()

print("Total revenue: ${total}")
print("Big sales: ${big}")
print(byRegion.join(" | "))
print("Best: ${best.map(fn(s) => s.product) ?? "none"}")
```

## Expected output

```text
Total revenue: 12750
Big sales: ["north/tea", "east/coffee", "south/cake"]
east: 3600 | north: 4775 | south: 4375
Best: coffee
```

## Common mistakes

- Forgetting that lambdas with block bodies need `return` when they produce a value.
- Long chains on one line — break them across lines starting each with `.`.
- Recomputing an expensive value inside a lambda in a loop; compute it once outside.

## Exercises

1. From `[1..=10]` (use `range(1, 10, true)`), compute the sum of the squares of the odd numbers.
2. Write `compose(f, g)` that returns a function applying `g` then `f`.

## Solutions

### Exercise 1

```oumua
let result = range(1, 10, true).filter(fn(n) => n % 2 == 1).map(fn(n) => n * n).reduce(0, fn(a, b) => a + b)
print(result)
```

Output:

```text
165
```

### Exercise 2

```oumua
function compose(f: (Integer) -> Integer, g: (Integer) -> Integer) -> (Integer) -> Integer {
    return fn(x) => f(g(x))
}
let incThenDouble = compose(fn(x) => x * 2, fn(x) => x + 1)
print(incThenDouble(4))
```

Output:

```text
10
```

## Learn more

- [Functions and lambdas](/docs/#/language/functions)
- [Collections](/docs/#/language/collections)

## Related tutorials

- [intermediate-05-interfaces](#/intermediate-05-interfaces)
- [intermediate-07-modules-and-packages](#/intermediate-07-modules-and-packages)
