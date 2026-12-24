# Your first project: a grade book
<!-- lesson: {"id": "beginner-10-first-project", "title": "Your first project: a grade book", "level": "beginner", "order": 10, "minutes": 30, "tags": ["project", "testing"], "related": ["beginner-09-maps-and-sets", "intermediate-01-optionals"], "docs": ["getting-started/project-structure", "advanced/testing"], "ai": false} -->

Time to put it together. You'll build a small grade book as a real project: several functions, a test, and a report.

## Objectives

- Structure a program as small functions
- Create a project with `oumua new` or Studio, and add a test
- Run tests and read their results

## Prerequisites

- Lessons 1–9 of the beginner path

## Steps

### 1. Create the project

In Studio: **New project** → **Hello** template → name it `gradebook`. With the CLI:

```sh
oumua new gradebook
cd gradebook
```

Your code goes in `src/main.oum`; tests go in `tests/`.

### 2. Model the data

Store each student's scores in a map from name to a list of integers:

```oumua
let grades: Map<String, List<Integer>> = {
    "Ada": [92, 88, 95],
    "Linus": [70, 64, 81],
}
print(grades.keys())
```

### 3. Write small functions

```oumua
function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

print(letter(average([92, 88, 95])))
```

### 4. Add a test

Create `tests/grades_test.oum`. Tests are `test "name" { ... }` blocks with assertions:

```oumua
function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

test "average of an empty list is zero" {
    assertEqual(average([]), 0.0)
}

test "average of three scores" {
    assertEqual(average([90, 80, 70]), 80.0)
}
```

Run them with **Test** in Studio or `oumua test`. In a real project you'd `export` the functions from `src/` and import them in the test file.

## The complete program

```oumua
function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

let grades: Map<String, List<Integer>> = {
    "Ada": [92, 88, 95],
    "Grace": [85, 79, 90],
    "Linus": [70, 64, 81],
}

var classTotal = 0.0
for name in grades.keys() {
    let avg = average(grades.get(name) ?? [])
    classTotal += avg
    print("${name.padEnd(6, " ")} ${avg.round()} ${letter(avg)}")
}
print("Class average: ${(classTotal / grades.length().toFloat()).round()}")
```

## Expected output

```text
Ada    92.0 A
Grace  85.0 B
Linus  72.0 C
Class average: 83.0
```

## Common mistakes

- Dividing by zero for a student with no scores — handle the empty list first.
- Putting tests in `src/main.oum` and forgetting they only run with `oumua test`.
- Comparing floats that went through arithmetic for exact equality in tests — round first if needed.

## Exercises

1. Add a function `best(scores)` that returns the highest score as `Integer?` and print each student's best score.
2. Write a test for `letter` that checks the boundaries 90.0 and 89.9.

## Solutions

### Exercise 1

```oumua
function best(scores: List<Integer>) -> Integer? {
    return scores.sortBy(fn(a, b) => a > b).first()
}
print(best([70, 64, 81]) ?? 0)
print(best([]) ?? 0)
```

Output:

```text
81
0
```

### Exercise 2

```oumua
function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

test "letter boundaries" {
    assertEqual(letter(90.0), "A")
    assertEqual(letter(89.9), "B")
}
```

## Learn more

- [Project structure](/docs/#/getting-started/project-structure)
- [Testing](/docs/#/advanced/testing)

## Related tutorials

- [beginner-09-maps-and-sets](#/beginner-09-maps-and-sets)
- [intermediate-01-optionals](#/intermediate-01-optionals)
