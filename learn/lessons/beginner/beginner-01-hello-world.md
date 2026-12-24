# Hello, world
<!-- lesson: {"id": "beginner-01-hello-world", "title": "Hello, world", "level": "beginner", "order": 1, "minutes": 10, "tags": ["basics"], "related": ["beginner-02-variables-and-types"], "docs": ["getting-started/first-program", "getting-started/running", "language/syntax"], "ai": false} -->

Every journey starts with one line of output. In this lesson you write, run and change your first OUMUA program.

## Objectives

- Run an OUMUA program in Studio, the Playground or the CLI
- Print text with `print`
- Insert values into text with `${...}`

## Prerequisites

- None — this is the first lesson.
- Either OUMUA Studio (desktop or web), the Playground, or the CLI installed.

## Steps

### 1. Print a line

Open the Playground or create a project in Studio with the **Hello** template, and replace the code with:

```oumua
print("Hello, world!")
```

Press **Run** (Ctrl+Enter). `print` writes a value followed by a new line.

### 2. Print several lines

Statements run from top to bottom, one per line. There are no semicolons.

```oumua
print("Hello, world!")
print("I'm learning OUMUA.")
```

### 3. Insert values

Inside double quotes, `${expression}` inserts the value of any expression:

```oumua
let name = "Ada"
print("Hello, ${name}!")
print("2 + 3 = ${2 + 3}")
```

`let` gives a value a name. You'll learn more about it in the next lesson.

### 4. Comments

Text after `--` is a comment; the compiler ignores it.

```oumua
-- This program greets the world.
print("Hello")   -- comments can follow code
```

## The complete program

```oumua
-- My first OUMUA program
let name = "Ada"
let language = "OUMUA"
print("Hello, world!")
print("Hello, ${name}! Welcome to ${language}.")
print("2 + 3 = ${2 + 3}")
```

## Expected output

```text
Hello, world!
Hello, Ada! Welcome to OUMUA.
2 + 3 = 5
```

## Common mistakes

- Using single quotes: strings use double quotes `"..."`.
- Writing `$name` instead of `${name}` — the braces are required.
- Misspelling `print` (for example `Print`): names are case-sensitive, and the compiler reports `undefined name`.

## Exercises

1. Print your own name and your favourite food on two lines.
2. Print the result of `7 * 6` inside a sentence: `Seven times six is 42`.

## Solutions

### Exercise 1

```oumua
print("My name is Grace.")
print("My favourite food is pasta.")
```

Output:

```text
My name is Grace.
My favourite food is pasta.
```

### Exercise 2

```oumua
print("Seven times six is ${7 * 6}")
```

Output:

```text
Seven times six is 42
```

## Learn more

- [Your first program](/docs/#/getting-started/first-program)
- [Running programs](/docs/#/getting-started/running)
- [Syntax](/docs/#/language/syntax)

## Related tutorials

- [beginner-02-variables-and-types](#/beginner-02-variables-and-types)
