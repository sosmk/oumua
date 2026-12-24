# Numbers and math
<!-- lesson: {"id": "beginner-04-numbers", "title": "Numbers and math", "level": "beginner", "order": 4, "minutes": 15, "tags": ["numbers"], "related": ["beginner-03-strings", "beginner-05-conditions"], "docs": ["language/operators", "language/types"], "ai": false} -->

OUMUA has two number types. Integers are exact and checked; floats are for measurements and fractions.

## Objectives

- Do arithmetic with `+ - * / %`
- Choose between Integer and Float
- Use the `math` namespace

## Prerequisites

- [Variables and types](#/beginner-02-variables-and-types)

## Steps

### 1. Integer arithmetic

```oumua
print(17 + 5)
print(17 - 5)
print(17 * 5)
print(17 / 5)    -- 3: integer division
print(17 % 5)    -- 2: remainder
```

### 2. Floats

```oumua
print(17.0 / 5.0)
print(2.5 * 4.0)
print((10.0 / 3.0).round())
```

### 3. Converting

```oumua
let n = 7
let half = n.toFloat() / 2.0
print(half)
print(half.toInteger())
```

### 4. The math namespace

```oumua
print(math.pi > 3.14)
print(math.sqrt(16.0))
print(math.pow(2.0, 10.0))
print(10.max(3))
print((-4).abs())
```

Integer overflow stops the program with a panic instead of silently wrapping around.

## The complete program

```oumua
let widthCm = 420
let heightCm = 297
let areaCm2 = widthCm * heightCm
let areaM2 = areaCm2.toFloat() / 10000.0
let diagonal = math.sqrt((widthCm * widthCm + heightCm * heightCm).toFloat())
let boxes = 25
let perShelf = 8
print("Area: ${areaCm2} cm² = ${areaM2} m²")
print("Diagonal: ${diagonal.round()} cm")
print("${boxes} boxes need ${(boxes + perShelf - 1) / perShelf} shelves, ${boxes % perShelf} on the last")
```

## Expected output

```text
Area: 124740 cm² = 12.474 m²
Diagonal: 514.0 cm
25 boxes need 4 shelves, 1 on the last
```

## Common mistakes

- Expecting a fraction from integer division: use floats when you need one.
- Mixing Integer and Float in one expression without converting.
- Forgetting that `round()` returns a Float; call `.toInteger()` if you need an Integer.

## Exercises

1. Convert 100 degrees Fahrenheit to Celsius: `(f - 32) * 5 / 9` with floats.
2. Print whether 2027 is a leap year (divisible by 4 and not by 100, or divisible by 400).

## Solutions

### Exercise 1

```oumua
let f = 100.0
let c = (f - 32.0) * 5.0 / 9.0
print(c.round())
```

Output:

```text
38.0
```

### Exercise 2

```oumua
let y = 2027
let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
print(leap)
```

Output:

```text
false
```

## Learn more

- [Operators](/docs/#/language/operators)
- [Types and inference](/docs/#/language/types)

## Related tutorials

- [beginner-03-strings](#/beginner-03-strings)
- [beginner-05-conditions](#/beginner-05-conditions)
