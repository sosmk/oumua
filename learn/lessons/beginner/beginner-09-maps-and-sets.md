# Maps and sets
<!-- lesson: {"id": "beginner-09-maps-and-sets", "title": "Maps and sets", "level": "beginner", "order": 9, "minutes": 20, "tags": ["collections"], "related": ["beginner-08-lists", "beginner-10-first-project"], "docs": ["language/collections"], "ai": false} -->

A map looks values up by key, like a dictionary. A set remembers which values you've seen, without duplicates.

## Objectives

- Create maps, read and update entries
- Loop over map keys
- Use sets to remove duplicates and test membership

## Prerequisites

- [Lists](#/beginner-08-lists)

## Steps

### 1. Maps

```oumua
let capitals = {"France": "Paris", "Japan": "Tokyo"}
capitals.set("Kenya", "Nairobi")
print(capitals.get("Japan") ?? "?")
print(capitals.get("Peru") ?? "unknown")
print(capitals.has("France"))
```

`get` returns an optional because the key might be missing.

### 2. Updating counts

```oumua
let counts: Map<String, Integer> = {}
for word in ["a", "b", "a"] {
    counts.set(word, (counts.get(word) ?? 0) + 1)
}
print(counts)
```

An empty map needs a type annotation, because there's nothing to infer the types from.

### 3. Looping over a map

```oumua
let stock = {"apples": 3, "pears": 0}
for item in stock.keys() {
    print("${item}: ${stock.get(item) ?? 0}")
}
```

### 4. Sets

Set literals use `#{...}`:

```oumua
let tags = #{"news", "sport"}
tags.add("news")      -- already there
tags.add("weather")
print(tags.length())
print(tags.has("sport"))
```

## The complete program

```oumua
let text = "the cat and the dog and the bird"
let counts: Map<String, Integer> = {}
let unique: Set<String> = #{}
for word in text.split(" ") {
    counts.set(word, (counts.get(word) ?? 0) + 1)
    unique.add(word)
}
print("Words: ${text.split(" ").length()}, unique: ${unique.length()}")
for word in counts.keys() {
    let n = counts.get(word) ?? 0
    if n > 1 { print("${word} appears ${n} times") }
}
print("Contains 'fish': ${unique.has("fish")}")
```

## Expected output

```text
Words: 8, unique: 5
the appears 3 times
and appears 2 times
Contains 'fish': false
```

## Common mistakes

- Using `map[key]` for a key that might be missing — it stops the program; use `get(key) ?? default`.
- Forgetting the type annotation on an empty map or set.
- Expecting a set to keep duplicates or a particular sort order (it keeps insertion order).

## Exercises

1. Build a map from fruit to price and print the total price of `["apple", "pear", "apple"]`.
2. Given two lists of guests, print the names that appear in both (use sets).

## Solutions

### Exercise 1

```oumua
let prices = {"apple": 2, "pear": 3}
var total = 0
for f in ["apple", "pear", "apple"] {
    total += prices.get(f) ?? 0
}
print(total)
```

Output:

```text
7
```

### Exercise 2

```oumua
let monday = #{"ada", "grace", "linus"}
let tuesday = #{"linus", "ada", "alan"}
print(monday.intersection(tuesday).toList())
```

Output:

```text
["ada", "linus"]
```

## Learn more

- [Collections](/docs/#/language/collections)

## Related tutorials

- [beginner-08-lists](#/beginner-08-lists)
- [beginner-10-first-project](#/beginner-10-first-project)
