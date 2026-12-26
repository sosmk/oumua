# Oumua Core

A small C engine that runs finished Oumua programs (`.oumb`) inside anything that can run C, including web pages.

- `oumua.h`, `oumua.c`, `natives.inc`: the whole engine. No other libraries, no `malloc`, no global state.
- `main.c`: runs a program on a computer. `cc -O2 -o oumua-core main.c oumua.c -lm`, then `./oumua-core program.oumb`. Set `OUMUA_MEMORY=64k` to limit its memory.
- `examples/rocket.c`: a complete example of putting Oumua inside something. A simulated rocket in C, flown by [an Oumua program](../examples/rocket_landing.oum).
- `web/`: the same engine for browsers. `build.sh` makes `core.wasm` and needs clang and lld. `core.js` is how a page uses it.
- `test/fuzz.c`: damages programs at random and runs them, to check that Core never leaves its memory.

The guide is in [docs/site/advanced/core.md](../docs/site/advanced/core.md). `tests/core.test.ts` checks that Core and the main engine give the same output for every test program.

## How it works

- **Memory.** Everything lives in the block you pass to `oumua_open`. It has its own allocator, and a mark and sweep collector that runs well before the block is full, so long-running programs don't break it into small pieces. A program that needs more stops with `out of memory`.
- **Code stays put.** The program file isn't copied, so it can stay in flash. A function is unpacked and checked the first time it's called.
- **Untrusted files.** Every instruction checks what it's given, so a damaged or hostile file ends in an error, not a crash.
- **Sharing time.** `oumua_step(vm, n)` returns after about `n` loop turns and calls. A single slow library call, such as joining a very long list, finishes first.
- **C stack.** Printing, comparing and JSON follow nested values with C recursion, up to 200 to 1,000 levels. On a small chip, keep values shallow or give the task a bigger stack.

Status: new, and not yet run on a physical board. Don't use it where a mistake could hurt someone.
