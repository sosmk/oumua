# Generics
<!-- lesson: {"id": "advanced-01-generics", "title": "Generics", "level": "advanced", "order": 1, "minutes": 25, "tags": ["generics"], "related": ["intermediate-09-testing", "advanced-02-async-tasks"], "docs": ["advanced/generics"], "ai": false} -->

Generic code works with many types while staying fully type-checked. You write it once with type parameters like `<T>`.

## Objectives

- Write generic functions and classes
- Constrain type parameters with interface bounds
- Know where generics aren't allowed

## Prerequisites

- [Testing your code](#/intermediate-09-testing)
- [Interfaces and composition](#/intermediate-05-interfaces)

## Steps

### 1. A generic function

```oumua
function lastOr<T>(items: List<T>, fallback: T) -> T {
    return items.last() ?? fallback
}
print(lastOr([1, 2, 3], 0))
print(lastOr(["a"], "none"))
```

`T` is inferred from the arguments.

### 2. A generic class

```oumua
class Pair<A, B> {
    let first: A
    let second: B
}
let p = Pair<String, Integer>("age", 36)
print("${p.first}=${p.second}")
```

### 3. Bounds

`<T: Interface>` lets you call the interface's methods on `T`:

```oumua
interface Named {
    function name() -> String
}
class Dog implements Named {
    function name() -> String { return "Rex" }
}
function greetAll<T: Named>(items: List<T>) -> List<String> {
    return items.map(fn(i) => "Hi ${i.name()}")
}
print(greetAll([Dog()]))
```

### 4. Limits

AI declarations can't be generic (`E0344`), and generic code is checked once against its bounds, so errors point at the generic definition rather than each use.

## The complete program

```oumua
interface Identified {
    function id() -> String
}

class Cache<T: Identified> {
    var items: Map<String, T> = {}
    var hits: Integer = 0
    var misses: Integer = 0

    function put(item: T) { self.items.set(item.id(), item) }

    function get(key: String) -> T? {
        let found = self.items.get(key)
        match found {
            Some(_) => { self.hits += 1 },
            None => { self.misses += 1 },
        }
        return found
    }

    function stats() -> String { return "${self.items.length()} items, ${self.hits} hits, ${self.misses} misses" }
}

class User implements Identified {
    let username: String
    let email: String
    function id() -> String { return self.username }
}

class Product implements Identified {
    let sku: String
    let priceCents: Integer
    function id() -> String { return self.sku }
}

let users = Cache<User>()
users.put(User("ada", "ada@example.com"))
users.put(User("linus", "linus@example.com"))
let products = Cache<Product>()
products.put(Product("TEA-1", 350))

print(users.get("ada").map(fn(u) => u.email) ?? "not found")
print(users.get("grace").map(fn(u) => u.email) ?? "not found")
print(products.get("TEA-1").map(fn(p) => p.priceCents) ?? 0)
print("users: ${users.stats()}")
print("products: ${products.stats()}")
```

## Expected output

```text
ada@example.com
not found
350
users: 2 items, 1 hits, 1 misses
products: 1 items, 1 hits, 0 misses
```

## Common mistakes

- Calling a method on `T` without a bound — add `<T: SomeInterface>`.
- Trying to make an `ai task` generic.
- Over-generalising: write the concrete version first, then extract the generic one.

## Exercises

1. Write `maxBy<T>(items: List<T>, key: (T) -> Integer) -> T?`.
2. Write a generic `Stack<T>` class with `push`, `pop` and `peek` (returning `T?`).

## Solutions

### Exercise 1

```oumua
function maxBy<T>(items: List<T>, key: (T) -> Integer) -> T? {
    return items.sortBy(fn(a, b) => key(a) > key(b)).first()
}
print(maxBy(["fig", "banana", "kiwi"], fn(s) => s.length()) ?? "")
```

Output:

```text
banana
```

### Exercise 2

```oumua
class Stack<T> {
    var items: List<T> = []
    function push(x: T) { self.items.push(x) }
    function pop() -> T? { return self.items.pop() }
    function peek() -> T? { return self.items.last() }
}
let s = Stack<Integer>()
s.push(1)
s.push(2)
print(s.peek() ?? 0)
print(s.pop() ?? 0)
print(s.pop() ?? 0)
print(s.pop() ?? 0)
```

Output:

```text
2
2
1
0
```

## Learn more

- [Generics](/docs/#/advanced/generics)

## Related tutorials

- [intermediate-09-testing](#/intermediate-09-testing)
- [advanced-02-async-tasks](#/advanced-02-async-tasks)
