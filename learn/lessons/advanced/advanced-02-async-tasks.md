# Async and tasks
<!-- lesson: {"id": "advanced-02-async-tasks", "title": "Async and tasks", "level": "advanced", "order": 2, "minutes": 25, "tags": ["async"], "related": ["advanced-01-generics", "advanced-03-ai-tasks"], "docs": ["advanced/async"], "ai": false} -->

Waiting for timers, files, networks and AI models shouldn't block everything else. OUMUA runs async work as tasks on one thread, with no data races.

## Objectives

- Declare `async` functions and `await` their results
- Run work concurrently and wait with `awaitAll`
- Measure elapsed time

## Prerequisites

- [Generics](#/advanced-01-generics)

## Steps

### 1. async and await

```oumua
async function later(n: Integer) -> Integer {
    await sleep(10)
    return n * 10
}
let t = later(4)      -- starts now, returns Task<Integer>
print(await t)
```

### 2. Concurrency

Start several tasks, then wait:

```oumua
async function job(name: String, ms: Integer) -> String {
    await sleep(ms)
    return name
}
let a = job("a", 30)
let b = job("b", 10)
print(await a)
print(await b)
```

Both timers run at the same time, so this takes about 30 ms, not 40.

### 3. awaitAll

```oumua
async function square(n: Integer) -> Integer {
    await sleep(1)
    return n * n
}
print(await awaitAll([1, 2, 3].map(fn(n) => square(n))))
```

### 4. No data races

A task only pauses at `await`. Between two `await`s, nothing else changes your variables, so you don't need locks.

## The complete program

```oumua
async function fetchPrice(product: String, delayMs: Integer) -> Integer {
    await sleep(delayMs)
    return match product {
        "tea" => 350,
        "cake" => 425,
        _ => 0,
    }
}

let started = time.monotonic()
let names = ["tea", "cake", "unknown"]
let prices = await awaitAll(names.map(fn(n) => fetchPrice(n, 40)))
let elapsed = time.monotonic() - started

for i in 0..names.length() { print("${names[i]}: ${prices[i]}") }
print("All three lookups ran at the same time: ${elapsed < 100.0}")
print("Total: ${prices.reduce(0, fn(a, b) => a + b)}")
```

## Expected output

```text
tea: 350
cake: 425
unknown: 0
All three lookups ran at the same time: true
Total: 775
```

## Common mistakes

- Forgetting `await` and printing a `Task` instead of its value.
- Using `await` in a non-async function (`E0510`) — mark it `async`.
- Awaiting each task right after starting it, which makes the work sequential.

## Exercises

1. Write `async function retry(times: Integer) -> Integer` that sleeps 5 ms per attempt and returns the number of attempts made.
2. Start three `sleep`-based tasks of 30, 20 and 10 ms and print their names in completion order using separate awaits.

## Solutions

### Exercise 1

```oumua
async function retry(times: Integer) -> Integer {
    var attempts = 0
    while attempts < times {
        await sleep(5)
        attempts += 1
    }
    return attempts
}
print(await retry(3))
```

Output:

```text
3
```

### Exercise 2

```oumua
async function job(name: String, ms: Integer) -> String {
    await sleep(ms)
    print("finished ${name}")
    return name
}
let tasks = [job("slow", 30), job("medium", 20), job("fast", 10)]
let done = await awaitAll(tasks)
print(done.length())
```

Output:

```text
finished fast
finished medium
finished slow
3
```

## Learn more

- [Async and tasks](/docs/#/advanced/async)

## Related tutorials

- [advanced-01-generics](#/advanced-01-generics)
- [advanced-03-ai-tasks](#/advanced-03-ai-tasks)
