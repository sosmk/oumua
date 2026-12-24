# Generics

Functions, classes and interfaces can take type parameters.

```oumua
function pairUp<A, B>(a: List<A>, b: List<B>) -> List<String> {
    var out: List<String> = []
    for i in 0..a.length().min(b.length()) {
        out.push("${a[i]}=${b[i]}")
    }
    return out
}

print(pairUp(["x", "y"], [1, 2, 3]))      -- ["x=1", "y=2"]
```

Type arguments are inferred from the arguments. You can also write them explicitly: `Box<Integer>(5)`.

## Bounds

A type parameter can require an interface. Inside the function you can then call the interface's methods:

```oumua
interface Sized {
    function size() -> Integer
}

class File implements Sized {
    let name: String
    let bytes: Integer
    function size() -> Integer { return self.bytes }
}

function largest<T: Sized>(items: List<T>) -> T? {
    var best: T? = None
    for it in items {
        let current = best.map(fn(b) => b.size()) ?? -1
        if it.size() > current { best = Some(it) }
    }
    return best
}

let biggest = largest([File("a.txt", 120), File("b.png", 4096)])
print(biggest.map(fn(f) => f.name) ?? "none")      -- b.png
```

## Generic classes and interfaces

```oumua
interface Repository<T> {
    function save(item: T)
    function all() -> List<T>
}

class MemoryRepository<T> implements Repository<T> {
    var items: List<T> = []
    function save(item: T) { self.items.push(item) }
    function all() -> List<T> { return self.items }
}

let repo = MemoryRepository<String>()
repo.save("first")
repo.save("second")
print(repo.all())
```

## Limits

- AI declarations (`ai task`, `ai agent`) can't be generic (`E0344`).
- Generic code is checked once against its bounds, not per use, so errors point at the generic definition.
