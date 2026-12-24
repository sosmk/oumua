# Async and tasks

OUMUA runs asynchronous work as **tasks** on a single thread, scheduled cooperatively by the VM. A task only pauses at `await`, so there are no data races.

## async functions

```oumua
async function slowDouble(n: Integer) -> Integer {
    await sleep(20)
    return n * 2
}

let a = slowDouble(1)        -- starts now; a is Task<Integer>
let b = slowDouble(2)        -- runs concurrently with a
print((await a) + (await b)) -- 6
```

Calling an `async function` starts it immediately and returns a `Task<T>`. `await` waits for it and gives the value. `await` works inside async functions and at the top level of a module.

## Waiting for many tasks

```oumua
async function square(n: Integer) -> Integer {
    await sleep(5)
    return n * n
}

let tasks = [1, 2, 3, 4].map(fn(n) => square(n))
let results = await awaitAll(tasks)
print(results)               -- [1, 4, 9, 16]
```

## Asynchronous standard functions

Functions that do I/O are async: `http.get`, `http.post`, `process.run`, `sleep`, the Cloud `store.*` API, and every AI declaration. They return a `Task` that you `await`.

## Errors in tasks

An `async function` that returns `Result` reports failures as values like any other function. A **panic** in any task stops the whole program.

## Timing

```oumua
let started = time.monotonic()
await sleep(10)
let elapsed = time.monotonic() - started
print(elapsed >= 10.0)       -- true
```

## When the program ends

The program finishes when the main module has run to the end and no task or pending I/O remains.
