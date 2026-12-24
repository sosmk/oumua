# Loops
<!-- lesson: {"id": "beginner-06-loops", "title": "Loops", "level": "beginner", "order": 6, "minutes": 15, "tags": ["control-flow", "loops"], "related": ["beginner-05-conditions", "beginner-07-functions"], "docs": ["language/control-flow"], "ai": false} -->

Loops repeat work: once per item in a list, once per number in a range, or while a condition holds.

## Objectives

- Iterate with `for ... in`
- Use ranges `a..b` and `a..=b`
- Repeat with `while`, and stop early with `break` and `continue`

## Prerequisites

- [Making decisions](#/beginner-05-conditions)

## Steps

### 1. for over a list

```oumua
let fruits = ["apple", "banana", "cherry"]
for fruit in fruits {
    print("I like ${fruit}")
}
```

### 2. Ranges

`1..4` is 1, 2, 3; `1..=4` includes 4.

```oumua
for i in 1..=3 {
    print("Round ${i}")
}
```

### 3. while

```oumua
var balance = 100
var months = 0
while balance > 0 {
    balance -= 30
    months += 1
}
print("Money lasts ${months} months")
```

### 4. break and continue

```oumua
for n in 1..20 {
    if n % 2 == 0 { continue }   -- skip even numbers
    if n > 9 { break }           -- stop the loop
    print(n)
}
```

## The complete program

```oumua
let prices = [12, 7, 30, 4, 18]
var total = 0
var expensive = 0
for p in prices {
    total += p
    if p > 15 { expensive += 1 }
}
print("Total: ${total}")
print("Expensive items: ${expensive}")

print("Countdown:")
var n = 3
while n > 0 {
    print(n)
    n -= 1
}
print("Lift off!")

for row in 1..=3 {
    print("*".repeat(row))
}
```

## Expected output

```text
Total: 71
Expensive items: 2
Countdown:
3
2
1
Lift off!
*
**
***
```

## Common mistakes

- Forgetting to change the variable in a `while` loop, which then never ends (hosted runs stop it at the time limit).
- Off-by-one with ranges: `0..3` stops at 2.
- Modifying a list while looping over it — build a new list instead.

## Exercises

1. Print the multiplication table of 7 from 7 × 1 to 7 × 5.
2. Find the first number above 100 that is divisible by 17, using `while`.

## Solutions

### Exercise 1

```oumua
for i in 1..=5 {
    print("7 x ${i} = ${7 * i}")
}
```

Output:

```text
7 x 1 = 7
7 x 2 = 14
7 x 3 = 21
7 x 4 = 28
7 x 5 = 35
```

### Exercise 2

```oumua
var n = 101
while n % 17 != 0 {
    n += 1
}
print(n)
```

Output:

```text
102
```

## Learn more

- [Conditions and loops](/docs/#/language/control-flow)

## Related tutorials

- [beginner-05-conditions](#/beginner-05-conditions)
- [beginner-07-functions](#/beginner-07-functions)
