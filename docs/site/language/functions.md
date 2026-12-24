# Functions and lambdas

## Functions

```oumua
function area(width: Float, height: Float) -> Float {
    return width * height
}

function log(message: String) {        -- no return type means Void
    print("[log] ${message}")
}

log("area is ${area(2.0, 3.5)}")
```

Parameters are immutable inside the function. Every path of a function with a return type must `return` a value (`E0501` otherwise).

## Functions are values

```oumua
function twice(f: (Integer) -> Integer, x: Integer) -> Integer {
    return f(f(x))
}

function inc(x: Integer) -> Integer { return x + 1 }

print(twice(inc, 5))                    -- 7
```

## Lambdas

`fn(params) => expression` or `fn(params) { statements }`. Parameter types can be left out when the context determines them.

```oumua
let square = fn(x: Integer) => x * x
let evens = [1, 2, 3, 4].filter(fn(x) => x % 2 == 0)
let shout = fn(s: String) -> String {
    let up = s.upper()
    return "${up}!"
}
print("${square(4)} ${evens} ${shout("hi")}")
```

## Closures

Lambdas capture variables from the surrounding scope by reference:

```oumua
var counter = 0
let bump = fn() { counter += 1 }
bump()
bump()
print(counter)          -- 2

function makeAdder(n: Integer) -> (Integer) -> Integer {
    return fn(x) => x + n
}
let add10 = makeAdder(10)
print(add10(5))         -- 15
```

## Generic functions

```oumua
function firstOr<T>(items: List<T>, fallback: T) -> T {
    return items.first() ?? fallback
}
print(firstOr([3, 4], 0))
print(firstOr(["x"], "none"))
```

More in [Generics](#/advanced/generics).

## Recursion

```oumua
function fib(n: Integer) -> Integer {
    if n < 2 { return n }
    return fib(n - 1) + fib(n - 2)
}
print(fib(20))
```

Deep recursion is limited by the VM's frame limit and ends in a panic rather than a crash.
