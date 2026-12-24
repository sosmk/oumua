# Conditions and loops

## if / else

```oumua
let n = 7
if n % 2 == 0 {
    print("even")
} else if n % 3 == 0 {
    print("divisible by three")
} else {
    print("odd")
}
```

Conditions must be `Boolean`; there is no "truthiness".

## while

```oumua
var i = 0
while i < 3 {
    print(i)
    i += 1
}
```

## for

`for` iterates lists, sets, map keys, the characters of a string and ranges.

```oumua
for fruit in ["apple", "pear"] { print(fruit) }
for i in 1..=3 { print(i) }                     -- 1 2 3
let ages = {"ada": 36, "linus": 21}
for name in ages.keys() { print("${name}: ${ages.get(name) ?? 0}") }
for ch in "hey" { print(ch) }
```

## break and continue

```oumua
for n in 1..100 {
    if n % 2 == 0 { continue }
    if n > 7 { break }
    print(n)            -- 1 3 5 7
}
```

## Choosing a value

`match` is the expression form of a condition:

```oumua
let score = 72
let grade = match score >= 90 {
    true => "A",
    false => match score >= 70 {
        true => "B",
        false => "C",
    },
}
print(grade)
```

See [Pattern matching](#/language/pattern-matching) for the full `match`.
