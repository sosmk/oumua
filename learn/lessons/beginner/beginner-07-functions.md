# Functions
<!-- lesson: {"id": "beginner-07-functions", "title": "Functions", "level": "beginner", "order": 7, "minutes": 20, "tags": ["functions"], "related": ["beginner-06-loops", "beginner-08-lists"], "docs": ["language/functions"], "ai": false} -->

Functions name a piece of logic so you can reuse it. In OUMUA, parameter and return types are always written out.

## Objectives

- Declare functions with parameters and return types
- Return values and call functions
- Split a problem into small functions

## Prerequisites

- [Loops](#/beginner-06-loops)

## Steps

### 1. Declaring a function

```oumua
function greet(name: String) -> String {
    return "Hello, ${name}!"
}
print(greet("Grace"))
```

### 2. Several parameters

```oumua
function area(width: Float, height: Float) -> Float {
    return width * height
}
print(area(3.0, 4.5))
```

### 3. No return value

A function without `->` returns nothing (`Void`):

```oumua
function announce(message: String) {
    print("*** ${message} ***")
}
announce("Sale today")
```

### 4. Functions calling functions

```oumua
function isEven(n: Integer) -> Boolean {
    return n % 2 == 0
}
function describe(n: Integer) -> String {
    if isEven(n) { return "${n} is even" }
    return "${n} is odd"
}
print(describe(7))
```

## The complete program

```oumua
function celsiusToFahrenheit(c: Float) -> Float {
    return c * 9.0 / 5.0 + 32.0
}

function describe(c: Float) -> String {
    if c < 0.0 { return "freezing" }
    if c < 20.0 { return "cool" }
    return "warm"
}

function report(city: String, c: Float) {
    print("${city}: ${c}°C / ${celsiusToFahrenheit(c)}°F, ${describe(c)}")
}

report("Oslo", -3.0)
report("London", 12.5)
report("Lisbon", 25.0)
```

## Expected output

```text
Oslo: -3.0°C / 26.6°F, freezing
London: 12.5°C / 54.5°F, cool
Lisbon: 25.0°C / 77.0°F, warm
```

## Common mistakes

- Leaving out a parameter type — every parameter needs one.
- Forgetting `return` on some path of a function that returns a value (`E0501`).
- Calling a function with arguments in the wrong order or of the wrong type.

## Exercises

1. Write `max3(a, b, c)` that returns the largest of three integers.
2. Write `isPalindrome(word)` that checks whether a word reads the same backwards (use `chars()` and `reverse()`).

## Solutions

### Exercise 1

```oumua
function max3(a: Integer, b: Integer, c: Integer) -> Integer {
    return a.max(b).max(c)
}
print(max3(4, 11, 7))
```

Output:

```text
11
```

### Exercise 2

```oumua
function isPalindrome(word: String) -> Boolean {
    let w = word.lower()
    return w.chars().reverse().join("") == w
}
print(isPalindrome("Level"))
print(isPalindrome("OUMUA"))
```

Output:

```text
true
false
```

## Learn more

- [Functions and lambdas](/docs/#/language/functions)

## Related tutorials

- [beginner-06-loops](#/beginner-06-loops)
- [beginner-08-lists](#/beginner-08-lists)
