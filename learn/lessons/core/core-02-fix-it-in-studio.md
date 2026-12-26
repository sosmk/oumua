# Find and fix mistakes in Studio
<!-- lesson: {"id": "core-02-fix-it-in-studio", "title": "Find and fix mistakes in Studio", "level": "core", "order": 2, "minutes": 20, "tags": ["studio", "debugging", "testing"], "related": ["core-01-studio", "intermediate-09-testing"], "docs": ["getting-started/studio", "advanced/debugging", "advanced/testing"], "ai": false} -->

Every program has mistakes at some point. Studio helps you catch some before you run, stop time to look at others, and make sure they don't come back.

## Objectives

- Read a problem before running
- Pause a program and look inside it
- Write a test that keeps a bug away

## Prerequisites

- [Your first project in Studio](#/core-01-studio)

## Steps

### 1. Read the red line

If you write `let speed: Integer = "fast"`, Studio underlines it straight away and says it expected an Integer and found a String. Open **Problems** at the bottom to see every mistake in the project. Click one to jump to it.

### 2. Pause the program

Some mistakes only show when the program runs. This one gives the wrong average:

```oumua
function average(numbers: List<Integer>) -> Integer {
    var sum = 0
    for i in 1..numbers.length() {
        sum += numbers[i]
    }
    return sum / numbers.length()
}
print(average([10, 20, 30]))
```

Click just left of the line number of `sum += numbers[i]`. A dot appears: the program will stop there. Press **Debug**, or F5.

### 3. Look around

While it's paused, Studio shows every variable. `i` is 1 the first time, so the program skipped `numbers[0]`. That's the bug. Lists start at 0.

| Key | What it does |
|---|---|
| F10 | Go to the next line |
| F11 | Go inside a function |
| F5 | Keep going until the next dot |

### 4. Fix it and write a test

Change `1..` to `0..`. Then add a test, so Studio can check it for you from now on:

```oumua
function average(numbers: List<Integer>) -> Integer {
    var sum = 0
    for number in numbers { sum += number }
    return sum / numbers.length()
}

test "the average of 10, 20 and 30 is 20" {
    assertEqual(average([10, 20, 30]), 20)
}
```

Press **Test**. A green tick means it works.

## The complete program

```oumua
function average(numbers: List<Integer>) -> Integer? {
    if numbers.isEmpty() { return None }
    return Some(numbers.reduce(0, fn(sum, n) => sum + n) / numbers.length())
}

print(average([10, 20, 30]))
print(average([]))
```

## Expected output

```text
Some(20)
None
```

## Common mistakes

- Changing several things at once. Fix one thing, run it, then fix the next.
- Forgetting the empty list. An average of nothing divides by zero, so this version returns `None`.

## Exercises

1. Write `biggest(numbers: List<Integer>) -> Integer?` that returns `None` for an empty list.
2. Write a test for it.

## Solutions

### Exercise 1

```oumua
function biggest(numbers: List<Integer>) -> Integer? {
    if numbers.isEmpty() { return None }
    return Some(numbers.reduce(numbers[0], fn(best, n) => best.max(n)))
}
print(biggest([4, 19, 7]))
```

Output:

```text
Some(19)
```

### Exercise 2

```oumua
function biggest(numbers: List<Integer>) -> Integer? {
    if numbers.isEmpty() { return None }
    return Some(numbers.reduce(numbers[0], fn(best, n) => best.max(n)))
}

test "finds the biggest number" {
    assertEqual(biggest([4, 19, 7]), Some(19))
    assertEqual(biggest([]), None)
}
```

## Learn more

- [Using Studio](/docs/#/getting-started/studio)
- [Debugging](/docs/#/advanced/debugging)
- [Testing](/docs/#/advanced/testing)

## Related tutorials

- [core-01-studio](#/core-01-studio)
- [intermediate-09-testing](#/intermediate-09-testing)
