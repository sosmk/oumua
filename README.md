# OUMUA

**One language for anything you can build.** Oumua is a typed programming language that's easy to read, has AI built in, and is small enough to put inside other things.

[Try it in your browser](https://oumua-lang.vercel.app/playground/) | [Demos](https://oumua-lang.vercel.app/demos/) | [Download Studio](https://oumua-lang.vercel.app/#download) | [Download Core](https://oumua-lang.vercel.app/core/) | [Lessons](https://oumua-lang.vercel.app/learn/) | [Docs](https://oumua-lang.vercel.app/docs/)

![Oumua Studio running an AI agent that wants to give a refund, with Allow and Deny buttons in the output](website/media/studio.webp)

## What it looks like

This is part of the program that [lands a simulated rocket](https://oumua-lang.vercel.app/demos/rocket/). You can fly it and change it in your browser:

```oumua
async function hold(height: Float) {
    while device.read("landed") == 0.0 {
        let tooLow = height - device.read("altitude")
        device.write("engine", 0.36 + tooLow * 0.02 - device.read("speed") * 0.05)
        await sleep(50)
    }
}
```

## See it run

Seven demos, each a simulated world run by one Oumua program you can change in your browser:

[![A rocket landing, flown by an Oumua program](website/media/rocket.webp)](https://oumua-lang.vercel.app/demos/)

| Demo | Program |
|---|---|
| [A living planet](https://oumua-lang.vercel.app/demos/planet/) | [planet.oum](examples/planet.oum) |
| [Land the rocket](https://oumua-lang.vercel.app/demos/rocket/) | [rocket_landing.oum](examples/rocket_landing.oum) |
| [A rover that finds its own way](https://oumua-lang.vercel.app/demos/rover/) | [rover.oum](examples/rover.oum) |
| [Move a satellite](https://oumua-lang.vercel.app/demos/orbit/) | [orbit.oum](examples/orbit.oum) |
| [48 drones, 48 programs](https://oumua-lang.vercel.app/demos/drones/) | [drones.oum](examples/drones.oum) |
| [Flyers that teach themselves](https://oumua-lang.vercel.app/demos/flyers/) | [flyers.oum](examples/flyers.oum) |
| [A 3D maze from nothing](https://oumua-lang.vercel.app/demos/maze/) | [maze.oum](examples/maze.oum) |

[How the demos work](docs/site/advanced/demos.md)

## Put it in anything

[Oumua Core](core/) is a small engine in C that runs finished Oumua programs inside games, apps, web pages, robots and microcontrollers. The whole rocket program is 3.8 KB and flies in 12 KB of memory. Core is new, and it hasn't been run on a physical board yet. [Download it](https://oumua-lang.vercel.app/core/) or [read how to use it](docs/site/advanced/core.md).

## AI that has to ask first

Say you want a `Ticket`. You get a `Ticket`, or an error you have to handle:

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

Agents can only call the tools you list, and the ones under `approve` wait for a person:

```oumua
--- Issues a refund.
tool function refund(orderId: String, cents: Integer) -> String {
    return "refunded ${cents} cents for ${orderId}"
}

ai agent support(message: String) -> String {
    instructions: "Resolve the customer's issue."
    tools: [refund]
    approve: [refund]
    maxSteps: 6
}
```

**See a bigger one:** [Night Shift](https://oumua-lang.vercel.app/playground/?example=night_shift) is a team of AI agents running a shop overnight while you decide what they're allowed to do. It runs in your browser with scripted AI answers. The code is in [examples/night_shift.oum](examples/night_shift.oum).

## Get started

* **No install:** open the [Playground](https://oumua-lang.vercel.app/playground/). It runs the real compiler on your device.
* **Desktop app:** [download Oumua Studio](https://oumua-lang.vercel.app/#download) for Mac, Windows or Linux. Click **Connect AI** to use a free local model through Ollama, or your own Claude or OpenAI key.
* **Command line:** you need [Node.js](https://nodejs.org) 22.5 or newer.

```sh
git clone https://github.com/sosmk/oumua.git
cd oumua
npm install
npm run build
npm run oumua -- run examples/hello.oum
```

It prints `Hello, World`. To type `oumua` instead of `npm run oumua --` on macOS or Linux, run this in the project folder:

```sh
export PATH="$PWD/bin:$PATH"
```

> **Status: v1.2.0, early.** The language, compiler, command line, Studio, Playground, and website accounts are ready to try. Connect AI has had little testing with real models. The Marketplace and Cloud hosting are in this repo but not open yet; they still need an independent security review. See [known limitations](docs/KNOWN_LIMITATIONS.md) and [exact status](docs/STATUS.md).

## Using a real model from the command line

```sh
oumua run --ai-model=ollama:llama3.2 my-app.oum
```

Put `--ai-model` before the file name. See the [AI guide](docs/AI.md) for Anthropic, OpenAI and Ollama setup.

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

## It's a full language without AI too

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

Apache-2.0. See [LICENSE](LICENSE).
