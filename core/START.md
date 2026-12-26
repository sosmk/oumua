# Oumua Core

Core runs finished Oumua programs inside something you're building: a game, an app, a web page, a robot or a microcontroller.

## Try it on your computer

You need a C compiler. On a Mac, run `xcode-select --install` once if you don't have one. In this folder:

```sh
cc -O2 -o rocket examples/rocket.c oumua.c -lm
./rocket examples/rocket.oumb
```

A simulated rocket lands itself. To give it a harder day, add conditions: `./rocket examples/rocket.oumb wind=-26 gusts=11 cut=600` is a storm where an engine fails at 600 metres. Its brain is `examples/rocket.oumb`, which was built from `examples/rocket_landing.oum`.

## Run your own program

Build it with Oumua, then run it with Core:

```sh
oumua build --release my-program.oum -o my-program.oumb
cc -O2 -o oumua-core main.c oumua.c -lm
./oumua-core my-program.oumb
```

## Put it in your project

Copy `oumua.h`, `oumua.c` and `natives.inc` next to your own code. `examples/rocket.c` shows the whole thing in about 100 lines: give Core some memory, connect your sensors and motors, and call `oumua_step` in your main loop.

For a web page, use `web/core.js` and `web/core.wasm`. To see them work, run `npx serve web` and open the address it prints.

The full guide: https://oumua-lang.vercel.app/docs/#/advanced/core

## Before you start

Core is new. It works on computers and in web browsers. It compiles for 32-bit ARM and RISC-V chips, but it hasn't been run on a physical board yet. Don't use it where a mistake could hurt someone.

Apache License 2.0. See LICENSE.
