# Working with text
<!-- lesson: {"id": "beginner-03-strings", "title": "Working with text", "level": "beginner", "order": 3, "minutes": 15, "tags": ["strings"], "related": ["beginner-02-variables-and-types", "beginner-04-numbers"], "docs": ["advanced/stdlib", "reference/stdlib"], "ai": false} -->

Strings are everywhere: names, messages, files. OUMUA strings come with many useful methods.

## Objectives

- Combine strings with `+` and interpolation
- Use string methods such as `upper`, `trim`, `split` and `replace`
- Convert text to numbers safely

## Prerequisites

- [Variables and types](#/beginner-02-variables-and-types)

## Steps

### 1. Joining text

```oumua
let first = "Ada"
let last = "Lovelace"
let full = first + " " + last
print(full)
print("Name length: ${full.length()}")
```

### 2. String methods

Methods are called with a dot:

```oumua
let raw = "  Hello OUMUA  "
print(raw.trim())
print(raw.trim().upper())
print(raw.contains("OUMUA"))
print(raw.trim().replace("Hello", "Hi"))
```

### 3. Splitting

`split` breaks a string into a list:

```oumua
let csv = "red,green,blue"
let colors = csv.split(",")
print(colors)
print(colors.length())
```

### 4. Text to numbers

`parseInteger` returns an optional (`Integer?`) because the text might not be a number. `??` supplies a fallback:

```oumua
let age = "42".parseInteger() ?? 0
let bad = "forty".parseInteger() ?? 0
print(age + 1)
print(bad)
```

## The complete program

```oumua
let input = "  ada lovelace,36,London  "
let parts = input.trim().split(",")
let name = parts[0]
let age = parts[1].parseInteger() ?? 0
let city = parts[2]
let initials = name.split(" ").map(fn(w) => w.substring(0, 1).upper()).join("")
print("Name: ${name.upper()}")
print("Initials: ${initials}")
print("Next year ${name} will be ${age + 1}")
print("Lives in ${city.lower()} (${city.length()} letters)")
```

## Expected output

```text
Name: ADA LOVELACE
Initials: AL
Next year ada lovelace will be 37
Lives in london (6 letters)
```

## Common mistakes

- Forgetting the parentheses on methods: `name.length` instead of `name.length()`.
- Using a parsed number without handling `None` — use `?? fallback` or `match`.
- Off-by-one with `substring(start, end)`: `end` is exclusive.

## Exercises

1. Turn `"hello world"` into `"Hello World"`.
2. Count how many times the letter `a` appears in `"banana bread"`.

## Solutions

### Exercise 1

```oumua
let words = "hello world".split(" ")
let titled = words.map(fn(w) => w.substring(0, 1).upper() + w.substring(1, w.length())).join(" ")
print(titled)
```

Output:

```text
Hello World
```

### Exercise 2

```oumua
print("banana bread".count("a"))
```

Output:

```text
4
```

## Learn more

- [Standard library tour](/docs/#/advanced/stdlib)
- [Standard library reference](/docs/#/reference/stdlib)

## Related tutorials

- [beginner-02-variables-and-types](#/beginner-02-variables-and-types)
- [beginner-04-numbers](#/beginner-04-numbers)
