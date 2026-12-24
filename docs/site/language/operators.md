# Operators

From lowest to highest precedence:

| Operators | Meaning |
|---|---|
| `..` `..=` | ranges (exclusive, inclusive) |
| `??` | optional default |
| `\|\|` | logical or (short-circuit) |
| `&&` | logical and (short-circuit) |
| `==` `!=` | equality (structural for lists, maps, sets, optionals, results; identity for class instances) |
| `<` `<=` `>` `>=` | comparison of numbers and strings |
| `+` `-` | addition, subtraction; `+` also concatenates strings (use `list.concat` for lists) |
| `*` `/` `%` | multiplication, division, remainder |
| `-x` `!x` `await x` | negation, not, await |
| `f(x)` `a.b` `a[i]` `x?` | call, member, index, error propagation |

```oumua
let a = 17
let b = 5
print(a / b)          -- 3 (integer division truncates toward zero)
print(a % b)          -- 2
print(17.0 / 5.0)     -- 3.4
print("ab" + "cd")    -- abcd
print([1, 2].concat([3]))   -- [1, 2, 3]
print(a > b && b > 0) -- true
let missing: String? = None
print(missing ?? "default")
for i in 0..3 { print(i) }   -- 0 1 2
```

## Assignment operators

`=`, `+=`, `-=`, `*=`, `/=`, `%=` work on `var` bindings, `var` fields and list/map elements.

```oumua
var total = 10
total -= 3
total *= 2
let counts: Map<String, Integer> = {"a": 1}
counts["a"] = (counts.get("a") ?? 0) + 1
print("${total} ${counts}")
```

## Checked arithmetic

Integer overflow and division by zero are panics. Use `Float` when you need IEEE behaviour (infinities and NaN).

## Indexing

`list[i]` and `map[key]` panic when the index or key doesn't exist. Use `list.get(i)` and `map.get(key)` to get an optional instead.
