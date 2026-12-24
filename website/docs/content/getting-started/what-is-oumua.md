# What is OUMUA?

OUMUA is a statically typed, general-purpose programming language with its own compiler, bytecode format and virtual machine. Its distinguishing feature is that AI is part of the language: `ai task`, `ai agent` and `tool function` declarations have typed results, explicit permissions, limits and offline tests.

OUMUA is also a set of tools around the language:

| Tool | What it's for |
|---|---|
| **OUMUA CLI** (`oumua`) | Create, run, test, debug, profile, format, package and deploy projects |
| **OUMUA Studio Desktop** | An IDE for macOS, Windows and Linux; projects are folders on your computer and it works offline |
| **Web Studio** | The same IDE in a browser; projects live in your account |
| **Playground** | Run single-file programs in the browser and share them |
| **Marketplace** | Find and publish packages: libraries, agents, tools and templates |
| **OUMUA Cloud** | Host apps with health-checked releases, logs, secrets, storage and workflows |

## A first look

```oumua
class Point {
    let x: Integer
    let y: Integer
}

function manhattan(a: Point, b: Point) -> Integer {
    return (a.x - b.x).abs() + (a.y - b.y).abs()
}

let home = Point(0, 0)
let shop = Point(3, -4)
print("Distance: ${manhattan(home, shop)}")
```

Running it prints `Distance: 7`.

## Design goals

- **Readable.** Familiar braces-and-keywords syntax, one obvious way to do common things.
- **Safe by default.** No null (use `T?`), errors are values (`Result<T, E>`), integers are checked, `match` must be exhaustive, bindings are immutable unless declared with `var`.
- **AI that behaves like code.** Model calls are declarations with types the compiler checks and limits the runtime enforces. Programs can be tested without a network.
- **Batteries included.** Strings, collections, JSON, HTTP, files, time, crypto and testing are in the standard library.

## How it runs

`oumua run` compiles source to bytecode and executes it on the OUMUA VM. The toolchain is implemented in TypeScript and runs on Node.js, but OUMUA programs are not translated to JavaScript. See [Compiler and runtime](#/reference/compiler).

## Where to go next

- [Install OUMUA](#/getting-started/install)
- [Your first program](#/getting-started/first-program)
- [Learning Center](/learn/) — 28 step-by-step lessons
