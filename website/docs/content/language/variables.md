# Variables and constants

## `let` and `var`

`let` creates an immutable binding; `var` creates one you can reassign.

```oumua
let pi = 3.14159
var count = 0
count = count + 1
count += 2
print("${pi} ${count}")
```

Assigning to a `let` binding is a compile-time error (`E0402`). Prefer `let`; use `var` only for values that really change.

## Type annotations

The type of a binding is inferred from its initializer. Add an annotation when you want a different (wider) type or when there is no value to infer from:

```oumua
let name = "Ada"                    -- String
var maybe: Integer? = None          -- needs the annotation: None alone has no element type
let scores: Map<String, Integer> = {}
maybe = Some(3)
print("${name} ${maybe ?? 0} ${scores.length()}")
```

## Scope

Bindings are block-scoped. An inner block can shadow an outer name.

```oumua
let x = 1
if x > 0 {
    let x = "inner"
    print(x)       -- inner
}
print(x)           -- 1
```

## Module-level bindings

Top-level `let`/`var` in a file are module variables. `export let` makes a constant importable from other files. In OUMUA Cloud apps, module variables keep their values between requests until the app restarts.

## Mutability of contents

`let` makes the *binding* immutable, not the value: you can still `push` to a `let` list. Classes control mutability per field with `let` and `var`.

```oumua
let items = [1, 2]
items.push(3)
print(items)       -- [1, 2, 3]
```
