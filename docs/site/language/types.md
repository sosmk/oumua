# Types and type inference

OUMUA is statically typed: every expression has a type known at compile time, and type errors are reported before the program runs.

## Built-in types

| Type | Values |
|---|---|
| `Integer` | 64-bit signed integers; overflow is a panic, not a wrap-around |
| `Float` | 64-bit IEEE-754 numbers |
| `String` | immutable Unicode text |
| `Boolean` | `true`, `false` |
| `List<T>` | ordered, growable |
| `Map<K, V>` | key–value pairs in insertion order |
| `Set<T>` | unique values in insertion order |
| `T?` | optional: `Some(value)` or `None` |
| `Result<T, E>` | `Ok(value)` or `Err(error)` |
| `Task<T>` | a running asynchronous computation |
| `(A, B) -> R` | function types |
| `Void`, `Never` | no value; never returns |

Classes and interfaces you declare are types too, and can be generic.

## Inference

Local bindings, lambda parameters (when the context gives them a type) and generic arguments are inferred:

```oumua
let n = 10                              -- Integer
let ratio = n.toFloat() / 4.0           -- Float
let names = ["ada", "grace"]            -- List<String>
let lengths = names.map(fn(s) => s.length())   -- List<Integer>; s is inferred as String
let first = names.first()               -- String?
print("${n} ${ratio} ${lengths} ${first ?? "none"}")
```

Function parameters and return types are always written explicitly. That keeps signatures readable and errors local.

## No implicit conversions

`Integer` and `Float` never mix silently, and nothing converts to `String` implicitly except in string interpolation.

```oumua
let a = 7
let b = 2.0
let mixed = a.toFloat() * b        -- 14.0
let back = mixed.toInteger()       -- 14
let text = "${a}"                  -- interpolation converts anything to text
let parsed = "42".parseInteger()   -- Integer? (None if it isn't a number)
print("${mixed} ${back} ${text} ${parsed ?? 0}")
```

## Assignability

A value of type `T` can be used where `T?` is expected (it becomes `Some`). A class can be used where an interface it `implements` is expected. Function types are compared by parameter and return types. Everything else must match exactly.

## Type of `match` and `if`

`match` is an expression whose arms must agree on a type. `if` is a statement; to choose between values, use `match` on a `Boolean`:

```oumua
let temperature = 31
let label = match temperature > 30 {
    true => "hot",
    false => "fine",
}
print(label)
```
