# Persistent data with the Cloud store
<!-- lesson: {"id": "advanced-08-persistent-data", "title": "Persistent data with the Cloud store", "level": "advanced", "order": 8, "minutes": 35, "tags": ["cloud", "data"], "related": ["advanced-07-cloud-apps", "advanced-09-debugging-and-profiling"], "docs": ["platform/storage", "platform/cloud", "advanced/json"], "ai": false} -->

Cloud apps keep data across restarts in a key-value store. OUMUA has no built-in SQL database yet, so this lesson shows the store, a repository pattern that keeps your code testable, and how to handle the store being unavailable.

## Objectives

- Read and write the `store` with `await` and `Result`
- Store structured data as JSON
- Hide storage behind an interface so code runs locally and on Cloud

## Prerequisites

- [Building a Cloud app](#/advanced-07-cloud-apps)
- [Interfaces and composition](#/intermediate-05-interfaces)

## Steps

### 1. The store API

```oumua
async function handle(req: HttpRequest) -> HttpResponse {
    let previous = await store.get("visits")
    let n = match previous {
        Ok(Some(v)) => (v.parseInteger() ?? 0) + 1,
        _ => 1,
    }
    let saved = await store.set("visits", "${n}")
    return HttpResponse(200, {}, "visits: ${n}")
}
```

`store.get`, `store.set`, `store.delete` and `store.keys(prefix)` are async and return `Result`s. Values are strings up to 64 KB; each app has up to 1000 keys.

### 2. Structured values

Encode with `json.stringify` before `store.set`, decode with `json.decode<T>` after `store.get`. Prefix keys by type (`note:1`, `user:ada`) so `store.keys("note:")` lists one kind.

### 3. A repository interface

Put storage behind an interface with two implementations: one using `store` (on Cloud) and one in memory (tests and local runs). The app logic doesn't change.

### 4. Outside Cloud

Every `store` call returns `Err` when the program isn't running on OUMUA Cloud. The program below detects that and falls back to memory, so you see the same behaviour in the Playground.

## The complete program

```oumua
class Note {
    let id: Integer
    let text: String
}

interface NoteRepository {
    async function save(note: Note) -> Boolean
    async function all() -> List<Note>
}

class MemoryRepository implements NoteRepository {
    var notes: List<Note> = []
    async function save(note: Note) -> Boolean {
        self.notes.push(note)
        return true
    }
    async function all() -> List<Note> { return self.notes }
}

class StoreRepository implements NoteRepository {
    async function save(note: Note) -> Boolean {
        let r = await store.set("note:${note.id}", json.stringify(note))
        return r.isOk()
    }
    async function all() -> List<Note> {
        let keys = (await store.keys("note:")).unwrapOr([])
        var out: List<Note> = []
        for k in keys {
            match await store.get(k) {
                Ok(Some(text)) => { out.push(json.decode<Note>(text).unwrapOr(Note(0, "?"))) },
                _ => {},
            }
        }
        return out
    }
}

async function pickRepository() -> NoteRepository {
    let probe = await store.get("probe")
    if probe.isOk() { return StoreRepository() }
    return MemoryRepository()
}

let repo = await pickRepository()
let onCloud = (await store.get("probe")).isOk()
print("Using ${match onCloud { true => "the Cloud store", false => "memory (not running on Cloud)" }}")
await repo.save(Note(1, "buy milk"))
await repo.save(Note(2, "call Ada"))
for n in await repo.all() { print("#${n.id}: ${n.text}") }
```

## Expected output

```text
Using memory (not running on Cloud)
#1: buy milk
#2: call Ada
```

## Common mistakes

- Forgetting `await` on store calls.
- Storing numbers and objects without converting to strings / JSON.
- Assuming the store is available in tests or the Playground — design for both cases.

## Exercises

1. Add `delete(id: Integer) -> Boolean` to the interface and the memory repository.
2. Write a function that builds a store key for a user's settings (`settings:<username>`, lower-case) and print it for `Ada`.

## Solutions

### Exercise 1

```oumua
class Note {
    let id: Integer
}
class MemoryRepository {
    var notes: List<Note> = [Note(1), Note(2)]
    function delete(id: Integer) -> Boolean {
        let before = self.notes.length()
        self.notes = self.notes.filter(fn(n) => n.id != id)
        return self.notes.length() < before
    }
}
let r = MemoryRepository()
print(r.delete(1))
print(r.delete(1))
print(r.notes.length())
```

Output:

```text
true
false
1
```

### Exercise 2

```oumua
function settingsKey(username: String) -> String { return "settings:${username.lower()}" }
print(settingsKey("Ada"))
```

Output:

```text
settings:ada
```

## Learn more

- [Storage](/docs/#/platform/storage)
- [Cloud](/docs/#/platform/cloud)
- [JSON](/docs/#/advanced/json)

## Related tutorials

- [advanced-07-cloud-apps](#/advanced-07-cloud-apps)
- [advanced-09-debugging-and-profiling](#/advanced-09-debugging-and-profiling)
