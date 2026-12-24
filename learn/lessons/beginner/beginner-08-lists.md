# Lists
<!-- lesson: {"id": "beginner-08-lists", "title": "Lists", "level": "beginner", "order": 8, "minutes": 20, "tags": ["collections"], "related": ["beginner-07-functions", "beginner-09-maps-and-sets"], "docs": ["language/collections", "reference/stdlib"], "ai": false} -->

A list holds many values of the same type in order. Lists grow as you add items.

## Objectives

- Create lists and read items by index
- Add, remove and search items
- Transform lists with `map`, `filter` and `reduce`

## Prerequisites

- [Functions](#/beginner-07-functions)

## Steps

### 1. Creating and reading

```oumua
let planets = ["Mercury", "Venus", "Earth"]
print(planets[0])
print(planets.length())
print(planets.get(10) ?? "no such planet")
```

`list[i]` stops the program if `i` is out of range; `list.get(i)` returns an optional instead.

### 2. Changing a list

```oumua
let todo = ["shop"]
todo.push("cook")
todo.push("clean")
todo.removeAt(0)
print(todo)
print(todo.contains("cook"))
```

### 3. map, filter, reduce

These take a small function (a lambda) written `fn(x) => ...`:

```oumua
let nums = [3, 8, 1, 6]
print(nums.map(fn(n) => n * 2))
print(nums.filter(fn(n) => n > 4))
print(nums.reduce(0, fn(sum, n) => sum + n))
```

### 4. Sorting

```oumua
let words = ["pear", "fig", "banana"]
print(words.sortBy(fn(a, b) => a.length() < b.length()))
```

## The complete program

```oumua
let scores = [72, 95, 58, 88, 64, 91]
let passed = scores.filter(fn(s) => s >= 60)
let total = scores.reduce(0, fn(sum, s) => sum + s)
let average = total.toFloat() / scores.length().toFloat()
let best = scores.sortBy(fn(a, b) => a > b).take(3)
let curved = scores.map(fn(s) => (s + 5).min(100))
print("Passed: ${passed.length()} of ${scores.length()}")
print("Average: ${average}")
print("Top three: ${best}")
print("Curved: ${curved}")
```

## Expected output

```text
Passed: 5 of 6
Average: 78.0
Top three: [95, 91, 88]
Curved: [77, 100, 63, 93, 69, 96]
```

## Common mistakes

- Indexing past the end with `list[i]` — check `length()` or use `get(i)`.
- Expecting `map` to change the list in place: it returns a new list.
- Mixing types in one list such as `[1, "two"]` — a list has one element type.

## Exercises

1. From `["ada", "grace", "linus"]`, print the names in upper case joined by `, `.
2. Return the second-largest number of `[4, 9, 2, 9, 7]` (ignore duplicates with `distinct`).

## Solutions

### Exercise 1

```oumua
let names = ["ada", "grace", "linus"]
print(names.map(fn(n) => n.upper()).join(", "))
```

Output:

```text
ADA, GRACE, LINUS
```

### Exercise 2

```oumua
let nums = [4, 9, 2, 9, 7]
let sorted = nums.distinct().sortBy(fn(a, b) => a > b)
print(sorted.get(1) ?? 0)
```

Output:

```text
7
```

## Learn more

- [Collections](/docs/#/language/collections)
- [Standard library reference](/docs/#/reference/stdlib)

## Related tutorials

- [beginner-07-functions](#/beginner-07-functions)
- [beginner-09-maps-and-sets](#/beginner-09-maps-and-sets)
