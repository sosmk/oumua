# Collections

## List

```oumua
let nums = [5, 3, 8]
nums.push(1)
print(nums.length())               -- 4
print(nums[0])                     -- 5 (panics if out of bounds)
print(nums.get(10) ?? -1)          -- -1
let sorted = nums.sortBy(fn(a, b) => a < b)
print(sorted)                      -- [1, 3, 5, 8]
print(nums.map(fn(n) => n * 10))
print(nums.filter(fn(n) => n > 4))
print(nums.reduce(0, fn(acc, n) => acc + n))
print(nums.any(fn(n) => n > 7))
print(nums.slice(1, 3))            -- [3, 8]
print(["a", "b"].join("-"))
```

## Map

```oumua
let stock: Map<String, Integer> = {"apples": 3}
stock.set("pears", 5)
stock["apples"] = 4
print(stock.get("kiwis") ?? 0)     -- 0
print(stock.has("pears"))          -- true
for item in stock.keys() { print("${item}: ${stock.get(item) ?? 0}") }
stock.remove("pears")
print(stock)
```

Map keys can be `String`, `Integer`, `Boolean` or `Float`. Iteration follows insertion order.

## Set

Set literals are written `#{a, b, c}`.

```oumua
let seen: Set<String> = #{}
for w in ["a", "b", "a"] { seen.add(w) }
print(seen.length())               -- 2
print(seen.has("a"))
let other = #{"b", "c"}
print(seen.union(other).toList())
print(seen.intersection(other).toList())
```

## Ranges

`a..b` excludes `b`; `a..=b` includes it. Ranges are iterable and `range(a, b, inclusive)` builds a list.

## Equality

Two collections are equal when their contents are equal: `[1, 2] == [1, 2]` is `true`.

The full method list is in the [standard library reference](#/reference/stdlib).
