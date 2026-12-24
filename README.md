# OUMUA

**One language. Infinite possibilities.**

OUMUA is a statically typed, general-purpose programming language with its own compiler,
bytecode format and virtual machine — designed so that AI capabilities can become a native,
explicit, permission-controlled part of the language while ordinary code stays deterministic.

**Try it in your browser:** the site in [`website/`](website/) has a Playground that runs the real compiler on your own device. No account needed.

> **Status: v1.0.0, early.** The language, compiler, command-line tools, local Studio and in-browser Playground are ready to try. The hosted parts (accounts, Marketplace, Cloud, billing) are in this repo but not open to the public. They still need an independent security review. See [known limitations](docs/KNOWN_LIMITATIONS.md) and [exact status](docs/STATUS.md).

![Oumua, the OUMUA mascot](assets/brand/png/social-banner-1500x500.png)

## Your first program

You need [Node.js](https://nodejs.org) 22.5 or newer. In a terminal, inside this folder:

```sh
npm install
npm run build
npm run oumua -- run examples/hello.oum
```

It prints `Hello, World`. Next, open `examples/`, change something and run it again. For the full editor on your own computer, run `npm run studio:local`.

## A quick look

```oumua
interface Shape {
    function area() -> Float
}

class Circle implements Shape {
    let radius: Float
    function area() -> Float { return math.pi * self.radius * self.radius }
}

function parse(text: String) -> Result<Float, String> {
    return match text.parseFloat() {
        Some(r) => Ok(r),
        None => Err("not a number: ${text}"),
    }
}

let shapes: List<Shape> = [Circle(parse("2.5").unwrapOr(1.0)), Circle(1.0)]
for s in shapes {
    print("area: ${s.area()}")
}
```

To type `oumua` instead of `npm run oumua --` on macOS or Linux, run this in the project folder:

```sh
export PATH="$PWD/bin:$PATH"
```

## Use

```sh
oumua new my-app          # scaffold a project
cd my-app
oumua run                 # compile + run src/main.oum
oumua test                # run `test "..." { }` blocks in tests/
oumua build               # write build/my-app.oumb (portable bytecode)
oumua run build/my-app.oumb
oumua check               # type-check only
oumua format [--check]    # format sources
oumua build --emit ir     # inspect the IR  (or --emit asm for bytecode)
oumua run file.oum --deny-fs --deny-net -- arg1 arg2
oumua debug app.oum --break 12   # breakpoints, step, inspect
oumua profile app.oum            # hot functions and lines
oumua doctor                     # check the installation
```

## Native AI

```oumua
class Ticket {
    let title: String
    let priority: Integer
}

ai task classify(message: String) -> Ticket {
    instructions: "Turn this customer message into a support ticket."
}

match await classify("The app crashes on login") {
    Ok(t) => print("${t.title} (p${t.priority})"),
    Err(e) => print("AI failed (${e.kind}): ${e.message}"),
}
```

Answers are validated against `Ticket` before your code sees them. Agents can call `tool function`s
under explicit permissions and human approval. Try it offline with `--ai-model=mock:demo`; see
[docs/AI.md](docs/AI.md) to connect Anthropic, OpenAI or Ollama.

## The language at a glance

* `let` (immutable) / `var` (mutable); inference with explicit annotations where useful
* `Integer` (checked 64-bit), `Float`, `String`, `Boolean`, `List<T>`, `Map<K,V>`, `Set<T>`,
  `T?` / `Optional<T>`, `Result<T,E>`, `Task<T>`, function types `(A) -> B`
* No implicit conversions: `1 + 2.0` is a compile error with a fix-it hint
* Classes, nominal interfaces, generics with interface bounds, closures
* `match` with exhaustiveness checking; `?` propagation; `??` defaults
* `async` / `await` on cooperative tasks; modules with `import`/`export`
* Built-in `test` blocks; `--` comments
* Errors with stable codes, source excerpts and hints; panics with OUMUA stack traces

Read the [language specification](docs/SPEC.md), the [AI guide](docs/AI.md), the
[standard library](docs/STDLIB.md), [diagnostic codes](docs/DIAGNOSTICS.md), the
[architecture](docs/ARCHITECTURE.md), [security model](docs/SECURITY.md), the
[status board](docs/STATUS.md), the [HTTP API](docs/API.md), [deployment](docs/DEPLOYMENT.md), [testing](docs/TESTING.md), [known limitations](docs/KNOWN_LIMITATIONS.md) and the [release notes](CHANGELOG.md).

## Repository layout

```
src/            compiler (lexer, parser, checker, ir, bytecode), runtime (vm, natives), cli
src/ai/         AI runtime, provider adapters, router
src/debug/      debugger engine, terminal debugger, profiler
src/std/        the standard prelude, written mostly in OUMUA
src/lsp/        language service (used by Studio's worker)
src/pkg/        semver, package archives, resolver/installer
platform/       HTTP server: accounts, admin, registry, marketplace, billing, mail, playground, cloud, runner
web/            design system, landing page, docs viewer, Studio, Playground, Marketplace, Cloud, Admin, account pages
docs/site/      Developer Hub guides (compiled into the docs site)
infrastructure/ systemd unit, Caddyfile, Dockerfiles, cron example (container setups not yet verified)
docs/           spec, architecture, roadmap, stdlib + diagnostics reference (generated)
examples/       runnable example programs
tests/          unit, golden-program, expected-failure and CLI end-to-end tests
scripts/        build helpers (std embedding, doc generation)
```

## License

Intended license for the core language and tooling: Apache-2.0 (open-core model; see the
roadmap for planned commercial products). Add the LICENSE file before publishing.
