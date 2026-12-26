# Put Oumua in anything

**Oumua Core** is a small engine that runs finished Oumua programs inside other things: a game, an app, a web page, a robot or a microcontroller. You write the program in Studio or the Playground, build it into one small `.oumb` file, and Core runs that file.

You can see it work in the [demos](https://oumua-lang.vercel.app/demos/). The worlds in them are simulations. Everything the rocket, rover and drones decide comes from an Oumua program running on Core. See [How the demos work](#/advanced/demos).

## Reading sensors and moving things

A program reaches the outside world by name, with `device`:

```oumua
async function keepWarm() {
    while true {
        let cold = device.read("temperature") < 20.0
        match cold {
            true => device.write("heater", 1.0),
            false => device.write("heater", 0.0),
        }
        await sleep(1000)
    }
}
```

| Function | What it does |
|---|---|
| `device.read(name)` | Reads a number, such as a sensor |
| `device.write(name, value)` | Sets a number, such as a motor or a light |
| `device.send(name, text)` | Sends text, such as over a radio or a cable |
| `device.receive(name)` | Takes the next text that has arrived, or `None` |

Whatever the program is built into decides which names exist. Using a name it doesn't have stops the program with a clear message, such as `this device has no input called 'temperature'`. The Playground and Studio 1.2 or newer give your program a pretend device: a slider for everything it reads and a meter for everything it sets. On the command line, use `oumua run --device=temperature=12 my-program.oum`.

## Building the file

```text
oumua build --release my-program.oum -o my-program.oumb
```

`--release` leaves out the information only a debugger needs. Library functions you don't use are always left out.

## Adding Core to a C or C++ project

[Download Core](https://oumua-lang.vercel.app/core/) and copy `oumua.c`, `oumua.h` and `natives.inc` into your project. There is nothing else to install. The same download has `core.js` and `core.wasm` for web pages.

```text
static uint8_t memory[32 * 1024];

static int read(void *ctx, const char *name, double *value) {
    if (strcmp(name, "temperature")) return 0;   /* no such input */
    *value = my_thermometer();
    return 1;
}

oumua_host host = { .millis = my_clock, .read = read, .set = my_outputs };
oumua_vm *vm = oumua_open(memory, sizeof memory, &host);
oumua_load(vm, program, program_size);

while (oumua_step(vm, 1000) < OUMUA_DONE) {
    /* the rest of your project keeps running here */
}
```

Core only uses the memory you give it, and `oumua_step` always comes back to you, even if the program is stuck in a loop. A complete example is in `examples/rocket.c`.

## What it needs

- About 41 KB of storage for the engine on a 32-bit ARM chip, plus your C library's math and number formatting.
- Memory for the program. The rocket program uses about 12 KB. 32 KB is a comfortable start.
- A 32-bit chip or bigger. An Arduino Uno is too small.

## What's different on Core

- Programs give the same results as in Studio. The last digit or two of `sin`, `cos` and similar functions can differ, because each device has its own math library.
- Files, `http`, `process`, `store` and AI calls return an `Err` your program can handle. `crypto` isn't available and stops the program.
- `sleep` and `time.monotonic` need a clock, and `time.now` needs the date. Your project provides them.
- `upper` and `lower` handle English and Western European letters.
- Programs built by an older version need to be built again.

## Where it stands

Core is new. It's tested on computers and in web browsers, and by running hundreds of thousands of deliberately damaged programs through it. It compiles for ARM and RISC-V chips, but it hasn't been run on a physical board yet. Don't use it for anything where a mistake could hurt someone.
